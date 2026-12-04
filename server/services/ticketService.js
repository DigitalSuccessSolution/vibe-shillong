import crypto from 'crypto'
import Razorpay from 'razorpay'
import Order from '../models/Order.js'
import Ticket from '../models/Ticket.js'
import Transaction from '../models/Transaction.js'
import Coupon from '../models/Coupon.js'
import Package from '../models/Package.js'
import { sendTicketEmail } from '../utils/emailService.js'
import { calculateOrderPricing, PaymentValidationError } from './pricingService.js'

const PROCESSING_LOCK_TIMEOUT_MS = 15000
const CONCURRENT_POLL_ATTEMPTS = 12
const CONCURRENT_POLL_INTERVAL_MS = 150

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getRazorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID
  const keySecret = process.env.RAZORPAY_KEY_SECRET

  if (!keyId || !keySecret || keyId === 'rzp_test_sample' || keySecret === 'sample_secret') {
    throw new PaymentValidationError(
      'Razorpay payment gateway credentials are not configured on the server.',
      500
    )
  }

  return { keyId, keySecret }
}

function createRazorpayClient() {
  const { keyId, keySecret } = getRazorpayCredentials()
  return {
    keyId,
    keySecret,
    client: new Razorpay({ key_id: keyId, key_secret: keySecret }),
  }
}

/**
 * Constant-time HMAC SHA256 hex digest comparison to mitigate timing attacks.
 */
function verifyHmacSignature(payload, secret, providedSignature) {
  if (!payload || !secret || !providedSignature) return false
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex')
  const expectedBuf = Buffer.from(expected, 'utf8')
  const providedBuf = Buffer.from(String(providedSignature).trim(), 'utf8')
  if (expectedBuf.length !== providedBuf.length) return false
  return crypto.timingSafeEqual(expectedBuf, providedBuf)
}

/**
 * Formats Razorpay payment entity details into a readable payment method label.
 */
export function formatPaymentMethod(entity = {}) {
  const method = String(entity.method || '').toLowerCase()
  if (method === 'upi') {
    return entity.vpa ? `UPI (${entity.vpa})` : 'UPI'
  }
  if (method === 'card') {
    const card = entity.card || {}
    const parts = [card.network || '', card.type ? card.type.toUpperCase() : '', card.last4 ? `•••• ${card.last4}` : '']
      .filter(Boolean)
      .join(' ')
    return parts ? `Card (${parts})` : 'Card'
  }
  if (method === 'netbanking') {
    return entity.bank ? `Netbanking (${entity.bank})` : 'Netbanking'
  }
  if (method === 'wallet') {
    return entity.wallet ? `Wallet (${entity.wallet})` : 'Wallet'
  }
  if (method === 'emi') return 'EMI'
  if (method === 'paylater') return 'PayLater'
  return method ? method.toUpperCase() : 'Razorpay'
}

/**
 * Generates a collision-free festival pass Ticket ID verified against MongoDB.
 */
export async function generateUniqueTicketId(prefix) {
  const firstWord = String(prefix || 'VIBE').split(/[-_\s]+/)[0]
  const cleanPrefix = firstWord.replace(/[^A-Za-z0-9]/g, '').slice(0, 5).toUpperCase() || 'VIBE'

  for (let attempt = 0; attempt < 10; attempt++) {
    const randomNum = crypto.randomInt(1000, 10000)
    const randomChars = crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 3)
    const candidateId = `${cleanPrefix}-${randomNum}-${randomChars}`
    const exists = await Ticket.exists({ ticketId: candidateId })
    if (!exists) return candidateId
  }

  throw new PaymentValidationError('Unable to allocate a unique Ticket ID. Please retry.', 500)
}

/**
 * Strictly resolves event display title from MongoDB Package collection.
 */
export async function getDynamicEventTitle(eventType) {
  const cleanKey = String(eventType || '').trim().toLowerCase()
  const pkg = await Package.findOne({ key: cleanKey }).lean()
  if (!pkg || !pkg.title) {
    throw new PaymentValidationError(`Package title configuration missing for "${cleanKey}".`, 500)
  }
  return pkg.timing ? `${pkg.title} (${pkg.timing})` : pkg.title
}

/**
 * Atomically claims email delivery lock (PENDING -> SENDING -> SENT / FAILED)
 * so concurrent processes never dispatch duplicate pass emails.
 */
export async function dispatchSingleTicketEmail(ticketObjectId) {
  const lockedTicket = await Ticket.findOneAndUpdate(
    { _id: ticketObjectId, emailStatus: 'PENDING' },
    { $set: { emailStatus: 'SENDING' } },
    { new: true }
  )

  if (!lockedTicket) return

  sendTicketEmail(lockedTicket)
    .then(async (result) => {
      const update = result?.success
        ? {
            $set: {
              emailStatus: 'SENT',
              emailMessageId: result.messageId || null,
              emailSentAt: new Date(),
              emailError: null,
            },
          }
        : {
            $set: {
              emailStatus: 'FAILED',
              emailError: result?.error || result?.reason || 'SMTP delivery failed',
            },
          }
      await Ticket.updateOne({ _id: lockedTicket._id }, update).catch(() => {})
    })
    .catch(async (err) => {
      await Ticket.updateOne(
        { _id: lockedTicket._id },
        { $set: { emailStatus: 'FAILED', emailError: err.message } }
      ).catch(() => {})
    })
}

/**
 * Polls MongoDB cleanly when a concurrent request (e.g. browser vs webhook) holds the active PROCESSING lock.
 */
async function waitForConcurrentFulfillment(orderId) {
  for (let i = 0; i < CONCURRENT_POLL_ATTEMPTS; i++) {
    const existingTicket = await Ticket.findOne({ orderId })
    if (existingTicket) {
      return { ticket: existingTicket, isNew: false }
    }
    await delay(CONCURRENT_POLL_INTERVAL_MS)
  }
  throw new PaymentValidationError(
    'Order fulfillment is currently completing. Please refresh in a moment to view your pass.',
    503
  )
}

/**
 * Pure stateless BookMyShow / Razorpay Order State-Machine fulfillment:
 * Atomically flips Order (CREATED | FAILED -> PROCESSING -> FULFILLED),
 * inserts single Ticket via unique partial indexes, updates Coupon/Transaction once,
 * and triggers audited single-send email delivery.
 */
async function fulfillVerifiedOrder({ orderId, paymentDetails }) {
  const paymentId = paymentDetails?.id
  if (!orderId || !paymentId) {
    throw new PaymentValidationError('Both orderId and paymentId are required.', 400)
  }

  // Fast-path return if ticket already exists for this order or payment
  const alreadyIssued = await Ticket.findOne({
    $or: [{ orderId }, { paymentId }],
  })
  if (alreadyIssued) {
    return { ticket: alreadyIssued, isNew: false }
  }

  const paymentMode = formatPaymentMethod(paymentDetails)
  const staleCutoff = new Date(Date.now() - PROCESSING_LOCK_TIMEOUT_MS)

  // Atomic distributed lock on the Order document itself (100% stateless across server clusters)
  const claimedOrder = await Order.findOneAndUpdate(
    {
      orderId,
      $or: [
        { status: { $in: ['CREATED', 'FAILED'] } },
        { status: 'PROCESSING', processingStartedAt: { $lt: staleCutoff } },
      ],
    },
    {
      $set: {
        status: 'PROCESSING',
        paymentId,
        paymentMode,
        processingStartedAt: new Date(),
      },
    },
    { new: true }
  )

  if (!claimedOrder) {
    const currentOrder = await Order.findOne({ orderId }).lean()
    if (!currentOrder) {
      throw new PaymentValidationError(`Order "${orderId}" does not belong to this website.`, 404)
    }
    return waitForConcurrentFulfillment(orderId)
  }

  const expectedPaise = Math.round(Number(claimedOrder.amountPayable) * 100)
  if (Number(paymentDetails.amount) !== expectedPaise) {
    await Order.updateOne({ _id: claimedOrder._id }, { $set: { status: 'CREATED', processingStartedAt: null } })
    throw new PaymentValidationError('Captured amount does not match server order total.', 400)
  }

  const ticketId = await generateUniqueTicketId(claimedOrder.eventType.toUpperCase())
  const now = new Date()

  const ticketPayload = {
    ticketId,
    customerName: claimedOrder.customerName,
    customerPhone: claimedOrder.customerPhone,
    customerEmail: claimedOrder.customerEmail,
    eventType: claimedOrder.eventType,
    eventTitle: claimedOrder.eventTitle,
    quantity: claimedOrder.quantity,
    amountPaid: claimedOrder.amountPayable,
    originalAmount: claimedOrder.originalAmount,
    discountAmount: claimedOrder.discountAmount,
    couponCode: claimedOrder.couponCode,
    paymentId,
    orderId,
    paymentMode,
    status: 'VALID',
    scannedAt: null,
    scannedBy: null,
    cancellationReason: null,
    cancelledAt: null,
    emailStatus: 'PENDING',
    emailMessageId: null,
    emailError: null,
    emailSentAt: null,
    createdAt: now,
    updatedAt: now,
  }

  let savedTicket = null
  let isNew = false

  try {
    const upsertResult = await Ticket.findOneAndUpdate(
      { orderId },
      { $setOnInsert: ticketPayload },
      {
        upsert: true,
        new: true,
        includeResultMetadata: true,
        timestamps: false,
      }
    )
    savedTicket = upsertResult?.value || null
    isNew =
      upsertResult?.lastErrorObject?.updatedExisting === false ||
      Boolean(upsertResult?.lastErrorObject?.upserted)
  } catch (err) {
    if (err.code === 11000) {
      savedTicket = await Ticket.findOne({ $or: [{ orderId }, { paymentId }] })
      isNew = false
    } else {
      await Order.updateOne({ _id: claimedOrder._id }, { $set: { status: 'CREATED', processingStartedAt: null } })
      throw err
    }
  }

  if (!savedTicket) {
    await Order.updateOne({ _id: claimedOrder._id }, { $set: { status: 'CREATED', processingStartedAt: null } })
    throw new PaymentValidationError('Failed to persist ticket record.', 500)
  }

  // Finalize Order state to FULFILLED
  await Order.updateOne(
    { _id: claimedOrder._id },
    {
      $set: {
        status: 'FULFILLED',
        ticketId: savedTicket.ticketId,
        ticketRef: savedTicket._id,
        paymentId,
        paymentMode,
        fulfilledAt: new Date(),
      },
    }
  )

  if (isNew) {
    if (savedTicket.couponCode) {
      await Coupon.findOneAndUpdate(
        {
          code: savedTicket.couponCode,
          $or: [{ usageLimit: null }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }],
        },
        { $inc: { usedCount: 1 } }
      ).catch((cErr) => console.warn('[Coupon increment warning]:', cErr.message))
    }

    await Transaction.findOneAndUpdate(
      { transactionId: paymentId },
      {
        $setOnInsert: {
          transactionId: paymentId,
          orderId,
          ticketId: savedTicket.ticketId,
          ticketRef: savedTicket._id,
          customerName: savedTicket.customerName,
          customerPhone: savedTicket.customerPhone,
          customerEmail: savedTicket.customerEmail,
          eventType: savedTicket.eventType,
          quantity: savedTicket.quantity,
          amount: savedTicket.amountPaid,
          originalAmount: savedTicket.originalAmount,
          discountAmount: savedTicket.discountAmount,
          couponCode: savedTicket.couponCode,
          currency: 'INR',
          paymentGateway: 'Razorpay',
          paymentMode,
          status: 'SUCCESS',
        },
      },
      { upsert: true, new: true }
    ).catch((txErr) => console.error('[Transaction upsert error]:', txErr.message))

    await dispatchSingleTicketEmail(savedTicket._id)
  }

  return { ticket: savedTicket, isNew }
}

/**
 * Step 1 of Checkout: Validates input & database pricing, creates Razorpay order,
 * and persists authoritative Order state machine record (CREATED) in MongoDB.
 */
export async function createRazorpayOrder({
  eventType,
  customerName,
  customerEmail,
  customerPhone,
  quantity,
  couponCode,
}) {
  const cleanName = String(customerName || '').trim()
  const cleanEmail = String(customerEmail || '').trim().toLowerCase()
  const cleanPhone = String(customerPhone || '').trim()

  if (!cleanName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanPhone.replace(/\D/g, '').length < 10) {
    throw new PaymentValidationError('Valid customer name, email, and 10-digit phone number are required.', 400)
  }

  const pricing = await calculateOrderPricing({
    eventType,
    quantity,
    couponCode,
    customerEmail: cleanEmail,
  })

  const eventTitle = pricing.pkg.timing
    ? `${pricing.pkg.title} (${pricing.pkg.timing})`
    : pricing.pkg.title

  const { keyId, client } = createRazorpayClient()
  const receipt = `vybe_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`

  const rzpOrder = await client.orders.create({
    amount: Math.round(pricing.finalPayable * 100),
    currency: 'INR',
    receipt,
    notes: {
      website: 'vibeshillong.com',
      platform: 'VYBE Shillong',
      eventName: 'VYBE Neon Festival',
      eventType: pricing.eventType,
      customerName: cleanName,
      customerEmail: cleanEmail,
      customerPhone: cleanPhone,
      quantity: String(pricing.quantity),
      couponCode: pricing.couponCode || '',
      discountAmount: String(pricing.discountAmount),
      originalAmount: String(pricing.originalAmount),
    },
  })

  await Order.create({
    orderId: rzpOrder.id,
    receipt,
    website: 'vibeshillong.com',
    eventType: pricing.eventType,
    eventTitle,
    quantity: pricing.quantity,
    unitPrice: pricing.unitPrice,
    originalAmount: pricing.originalAmount,
    discountAmount: pricing.discountAmount,
    amountPayable: pricing.finalPayable,
    couponCode: pricing.couponCode,
    customerName: cleanName,
    customerEmail: cleanEmail,
    customerPhone: cleanPhone,
    status: 'CREATED',
  })

  return {
    orderId: rzpOrder.id,
    amount: rzpOrder.amount,
    currency: rzpOrder.currency,
    keyId,
  }
}

/**
 * Step 2 (Frontend Callback): Verifies Razorpay signature + gateway capture,
 * then fulfills the persisted Order atomically.
 */
export async function verifyAndFulfillRazorpayPayment({
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
}) {
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    throw new PaymentValidationError('Payment verification failed: Missing Razorpay payment details.', 400)
  }

  const { keySecret, client } = createRazorpayClient()

  if (!verifyHmacSignature(`${razorpay_order_id}|${razorpay_payment_id}`, keySecret, razorpay_signature)) {
    throw new PaymentValidationError('Payment verification failed: Invalid transaction signature.', 400)
  }

  const orderExists = await Order.exists({ orderId: razorpay_order_id })
  if (!orderExists) {
    throw new PaymentValidationError('Order record not found on server.', 404)
  }

  let paymentDetails
  let orderDetails
  try {
    ;[paymentDetails, orderDetails] = await Promise.all([
      client.payments.fetch(razorpay_payment_id),
      client.orders.fetch(razorpay_order_id),
    ])
  } catch (gatewayErr) {
    throw new PaymentValidationError(
      `Unable to confirm transaction with Razorpay gateway: ${gatewayErr.error?.description || gatewayErr.message}`,
      502
    )
  }

  if (!paymentDetails || !orderDetails) {
    throw new PaymentValidationError('Razorpay payment or order record could not be verified.', 502)
  }

  if (paymentDetails.order_id !== razorpay_order_id) {
    throw new PaymentValidationError('Payment does not belong to this Razorpay order.', 400)
  }

  if (paymentDetails.amount !== orderDetails.amount) {
    throw new PaymentValidationError('Paid amount does not match server order total.', 400)
  }

  if (paymentDetails.status === 'authorized' && !paymentDetails.captured) {
    paymentDetails = await client.payments.capture(
      razorpay_payment_id,
      paymentDetails.amount,
      paymentDetails.currency || 'INR'
    )
  }

  if (paymentDetails.status !== 'captured') {
    throw new PaymentValidationError(
      `Payment is not captured (current status: ${paymentDetails.status}).`,
      400
    )
  }

  return fulfillVerifiedOrder({ orderId: razorpay_order_id, paymentDetails })
}

/**
 * Step 2B (Webhook Handler): Authenticates webhook event and executes the exact same
 * atomic Order state-machine fulfillment. Foreign multi-site orders do not exist in Orders DB -> ignored cleanly.
 */
export async function processRazorpayWebhook({ rawBody, body, signature }) {
  const configuredWebhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim()
  const hasRealWebhookSecret = Boolean(
    configuredWebhookSecret && configuredWebhookSecret !== 'sample_secret'
  )

  if (hasRealWebhookSecret) {
    if (!Buffer.isBuffer(rawBody) || !verifyHmacSignature(rawBody, configuredWebhookSecret, signature)) {
      throw new PaymentValidationError('Invalid or missing Razorpay webhook signature.', 400)
    }
  }

  const event = body?.event
  if (!event) {
    return { status: 'ignored', message: 'Empty webhook event' }
  }

  if (event === 'payment.captured' || event === 'order.paid') {
    let paymentEntity = body.payload?.payment?.entity || {}
    const orderEntity = body.payload?.order?.entity || {}
    const orderId = paymentEntity.order_id || orderEntity.id || ''

    if (!orderId) {
      return { status: 'ignored', message: 'Ignored external transaction without order_id' }
    }

    // Strict Order Ownership Check (Natural Multi-Site Gateway Isolation)
    const localOrder = await Order.findOne({ orderId }).lean()
    if (!localOrder) {
      return {
        status: 'ignored',
        message: 'Ignored: Order does not belong to vibeshillong.com',
      }
    }

    const { client } = createRazorpayClient()
    if (!hasRealWebhookSecret || !paymentEntity.id) {
      const fetchedPayment = paymentEntity.id
        ? await client.payments.fetch(paymentEntity.id)
        : await client.orders
            .fetchPayments(orderId)
            .then((res) => res?.items?.find((p) => p.status === 'captured' || p.status === 'authorized'))

      if (!fetchedPayment || fetchedPayment.order_id !== orderId) {
        return { status: 'ignored', message: 'No verified gateway payment found for order' }
      }
      paymentEntity = fetchedPayment
    }

    if (paymentEntity.status === 'authorized' && !paymentEntity.captured) {
      paymentEntity = await client.payments.capture(
        paymentEntity.id,
        paymentEntity.amount,
        paymentEntity.currency || 'INR'
      )
    }

    if (paymentEntity.status !== 'captured') {
      return { status: 'ignored', message: `Ignored non-captured payment status: ${paymentEntity.status}` }
    }

    await fulfillVerifiedOrder({ orderId, paymentDetails: paymentEntity })
    return { status: 'ok' }
  }

  if (event === 'payment.failed') {
    let paymentEntity = body.payload?.payment?.entity || {}
    if (!paymentEntity.id || !paymentEntity.order_id) {
      return { status: 'ignored', message: 'Missing failed payment/order identifiers' }
    }

    const localOrder = await Order.findOne({ orderId: paymentEntity.order_id }).lean()
    if (!localOrder) {
      return { status: 'ignored', message: 'Ignored failure from another website' }
    }

    if (!hasRealWebhookSecret) {
      const { client } = createRazorpayClient()
      paymentEntity = await client.payments.fetch(paymentEntity.id)
      if (!paymentEntity || paymentEntity.status !== 'failed') {
        return { status: 'ignored', message: 'Payment failure not confirmed by gateway' }
      }
    }

    await Order.updateOne(
      { orderId: localOrder.orderId, status: 'CREATED' },
      { $set: { status: 'FAILED', paymentId: paymentEntity.id } }
    )

    const errorReason = paymentEntity.error_description || paymentEntity.error_reason || 'Gateway payment failed'
    await Transaction.findOneAndUpdate(
      { transactionId: paymentEntity.id },
      {
        $setOnInsert: {
          transactionId: paymentEntity.id,
          orderId: localOrder.orderId,
          customerName: localOrder.customerName,
          customerPhone: localOrder.customerPhone,
          customerEmail: localOrder.customerEmail,
          eventType: localOrder.eventType,
          quantity: localOrder.quantity,
          amount: (paymentEntity.amount || 0) / 100,
          currency: 'INR',
          paymentGateway: 'Razorpay',
          paymentMode: formatPaymentMethod(paymentEntity),
          status: 'FAILED',
          failureReason: errorReason,
        },
      },
      { upsert: true }
    ).catch((txErr) => console.error('[Failed Transaction log error]:', txErr.message))

    return { status: 'ok' }
  }

  if (event === 'refund.processed' || event === 'refund.created') {
    const refundEntity = body.payload?.refund?.entity || {}
    const paymentId = refundEntity.payment_id
    const refundAmount = (refundEntity.amount || 0) / 100

    if (!paymentId) {
      return { status: 'ignored', message: 'Missing payment_id on refund webhook' }
    }

    if (!hasRealWebhookSecret) {
      const { client } = createRazorpayClient()
      const paymentState = await client.payments.fetch(paymentId)
      if (!paymentState || paymentState.status !== 'refunded') {
        return { status: 'ignored', message: 'Refund status not confirmed by gateway' }
      }
    }

    const updatedTx = await Transaction.findOneAndUpdate(
      { transactionId: paymentId },
      { status: 'REFUNDED', refundAmount },
      { new: true }
    )
    if (updatedTx) {
      const newlyCancelledTicket = await Ticket.findOneAndUpdate(
        { paymentId, status: { $ne: 'CANCELLED' } },
        {
          $set: {
            status: 'CANCELLED',
            cancellationReason: `Refunded ₹${refundAmount} via Razorpay`,
            cancelledAt: new Date(),
          },
        }
      )
      if (newlyCancelledTicket?.couponCode) {
        await Coupon.findOneAndUpdate(
          { code: newlyCancelledTicket.couponCode, usedCount: { $gt: 0 } },
          { $inc: { usedCount: -1 } }
        ).catch(() => {})
      }
      if (updatedTx.orderId) {
        await Order.updateOne({ orderId: updatedTx.orderId }, { $set: { status: 'REFUNDED' } })
      }
    }

    return { status: 'ok' }
  }

  return { status: 'ok' }
}
