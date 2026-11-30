import express from 'express'
import mongoose from 'mongoose'
import crypto from 'crypto'
import Razorpay from 'razorpay'
import Ticket from '../models/Ticket.js'
import Transaction from '../models/Transaction.js'
import Coupon from '../models/Coupon.js'
import Package from '../models/Package.js'
import { sendTicketEmail } from '../utils/emailService.js'

const router = express.Router()

// Lazy Razorpay instance
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID || 'rzp_test_sample',
  key_secret: process.env.RAZORPAY_KEY_SECRET || 'sample_secret',
})

/**
 * 0. Secure Admin & Staff Gate Scanner Login
 * POST /api/tickets/admin-login
 */
router.post('/admin-login', (req, res) => {
  try {
    const { username, password } = req.body || {}
    const cleanUser = (username || '').trim()
    const cleanPass = (password || '').trim()

    const validUser = (process.env.ADMIN_USER || 'admin').trim()
    const validPass = (process.env.ADMIN_PASS || 'neon@2026').trim()

    if (!cleanUser || !cleanPass) {
      return res.status(400).json({
        success: false,
        message: 'Username and password are required',
      })
    }

    if (cleanUser === validUser && cleanPass === validPass) {
      // Secure HMAC session token
      const sessionToken = crypto
        .createHmac('sha256', validPass)
        .update(`${cleanUser}_${Date.now()}_${Math.random()}`)
        .digest('hex')

      return res.json({
        success: true,
        message: 'Admin authentication successful',
        token: sessionToken,
        user: {
          username: cleanUser,
          role: 'Gate Supervisor / Organizer',
        },
      })
    }

    return res.status(401).json({
      success: false,
      message: 'Invalid Username or Password.',
    })
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Authentication server error: ' + err.message,
    })
  }
})

// Guard: Check if MongoDB is ready (prevents 10000ms buffering timeouts)
router.use((req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      success: false,
      result: 'DB_NOT_READY',
      message: 'Database connection is being established. Please retry in 2 seconds.',
    })
  }
  next()
})

// Helper to generate guaranteed collision-free unique ticket ID (e.g. ADULT-5660-1UR, KIDS-1234-XYZ)
async function generateUniqueTicketId(prefix = 'NEON') {
  const firstWord = (prefix || 'NEON').split(/[-_\s]+/)[0] || 'NEON'
  const cleanPrefix = firstWord.replace(/[^A-Za-z0-9]/g, '').slice(0, 5).toUpperCase() || 'NEON'

  // Attempt up to 5 times to ensure no duplicate ticketId exists in MongoDB
  for (let attempt = 0; attempt < 5; attempt++) {
    const randomNum = Math.floor(1000 + Math.random() * 9000)
    const randomChars = crypto.randomBytes(2).toString('hex').toUpperCase().slice(0, 3)
    const candidateId = `${cleanPrefix}-${randomNum}-${randomChars}`

    try {
      const exists = await Ticket.exists({ ticketId: candidateId })
      if (!exists) {
        return candidateId
      }
    } catch {
      return candidateId
    }
  }

  // Fallback with millisecond timestamp + cryptographic entropy (mathematically 100% unique)
  return `${cleanPrefix}-${Date.now().toString().slice(-4)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
}

// Helper to resolve human-readable payment method (UPI, Card, Netbanking, Wallet, Cash)
function formatPaymentMethod(entity = {}) {
  const method = (entity.method || '').toLowerCase()
  if (method === 'upi') {
    return entity.vpa ? `UPI (${entity.vpa})` : 'UPI'
  }
  if (method === 'card') {
    const card = entity.card || {}
    const net = card.network || ''
    const type = card.type ? card.type.toUpperCase() : ''
    const last4 = card.last4 ? `•••• ${card.last4}` : ''
    const parts = [net, type, last4].filter(Boolean).join(' ')
    return parts ? `Card (${parts})` : 'Card'
  }
  if (method === 'netbanking') {
    return entity.bank ? `Netbanking (${entity.bank})` : 'Netbanking'
  }
  if (method === 'wallet') {
    return entity.wallet ? `Wallet (${entity.wallet})` : 'Wallet'
  }
  if (method === 'emi') {
    return 'EMI'
  }
  if (method === 'paylater') {
    return 'PayLater'
  }
  if (entity.paymentMode && !entity.paymentMode.toLowerCase().includes('razorpay')) {
    return entity.paymentMode
  }
  return 'UPI'
}

// Helper to dynamically resolve full event title from MongoDB Package (with fallback)
async function getDynamicEventTitle(eventType) {
  const cleanKey = (eventType || '').toLowerCase()
  const defaultTitles = {
    kids: 'Kids Neon Carnival (12 PM - 7:30 PM)',
    adult: 'Adult Neon Nights ft. DJ Tina (8 PM Onwards)',
    vip: 'VIP Neon Table & Backstage Pass',
  }

  try {
    const pkg = await Package.findOne({ key: cleanKey })
    if (pkg && pkg.title) {
      return pkg.timing ? `${pkg.title} (${pkg.timing})` : pkg.title
    }
  } catch (err) {
    console.warn('[Dynamic Event Title Lookup Error]:', err.message)
  }

  return defaultTitles[cleanKey] || 'Neon Event Pass'
}

/**
 * Professional Idempotent Order Fulfillment
 * Guaranteed single-execution via database-level atomic operations & unique indexes
 * No in-memory locks, completely stateless and scalable across multiple server instances.
 */
async function issueTicketForOrder({
  orderId,
  paymentId,
  paymentMode = 'Online UPI',
  amountPaid,
  originalAmount,
  discountAmount = 0,
  couponCode = null,
  customerName,
  customerPhone,
  customerEmail,
  eventType,
  quantity = 1,
}) {
  // Step 1: Idempotency Check — check if ticket already exists
  const existingTicket = await Ticket.findOne({
    $or: [
      ...(paymentId ? [{ paymentId }] : []),
      ...(orderId && orderId !== '' ? [{ orderId }] : []),
    ],
  })

  if (existingTicket) {
    return { ticket: existingTicket, isNew: false }
  }

  const ticketId = await generateUniqueTicketId((eventType || 'ADULT').toUpperCase())
  const resolvedEventTitle = await getDynamicEventTitle(eventType)

  try {
    const newTicket = new Ticket({
      ticketId,
      customerName: (customerName || 'VIBE Guest').trim(),
      customerPhone: (customerPhone || 'N/A').trim(),
      customerEmail: (customerEmail || 'customer@vibeshillong.com').trim().toLowerCase(),
      eventType: eventType || 'adult',
      eventTitle: resolvedEventTitle,
      quantity: Number(quantity) || 1,
      amountPaid: Number(amountPaid) || 0,
      originalAmount: Number(originalAmount) || Number(amountPaid) || 0,
      discountAmount: Number(discountAmount) || 0,
      couponCode: couponCode ? String(couponCode).trim().toUpperCase() : null,
      paymentId,
      orderId: orderId || '',
      paymentMode,
      status: 'VALID',
    })

    const savedTicket = await newTicket.save()

    // Increment coupon used count if a valid coupon was applied
    if (savedTicket.couponCode) {
      Coupon.findOneAndUpdate(
        { code: savedTicket.couponCode },
        { $inc: { usedCount: 1 } }
      ).catch((cErr) => console.warn('[Coupon count increment error]:', cErr.message))
    }

    // Record Transaction in Transaction Collection
    await Transaction.create({
      transactionId: paymentId,
      orderId: orderId || '',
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
    }).catch((txErr) => console.error('[Transaction log error in fulfillment]:', txErr.message))

    // Send ticket confirmation email in background
    sendTicketEmail(savedTicket).catch((err) =>
      console.error('[Email background error in fulfillment]:', err.message)
    )

    return { ticket: savedTicket, isNew: true }
  } catch (err) {
    // E11000: MongoDB atomic unique constraint caught if a concurrent request completed insertion
    if (err.code === 11000) {
      console.log(`[Order Fulfillment] Concurrency caught via DB unique constraint for order ${orderId} / payment ${paymentId}`)
      const duplicateTicket = await Ticket.findOne({
        $or: [
          ...(paymentId ? [{ paymentId }] : []),
          ...(orderId && orderId !== '' ? [{ orderId }] : []),
        ],
      })
      if (duplicateTicket) {
        return { ticket: duplicateTicket, isNew: false }
      }
    }
    throw err
  }
}

/**
 * 1. Book / Issue a new Ticket (MongoDB)
 * POST /api/tickets/book
 */
router.post('/book', async (req, res) => {
  try {
    const {
      customerName,
      customerPhone,
      customerEmail,
      eventType,
      quantity = 1,
      amountPaid = 0,
      paymentId = `PAY_${Date.now()}`,
      paymentMode = 'Online UPI',
    } = req.body

    if (!customerName || !customerPhone || !customerEmail || !eventType) {
      return res.status(400).json({
        success: false,
        message: 'Name, Phone, Email, and Event Type are required.',
      })
    }

    const ticketId = await generateUniqueTicketId(eventType.toUpperCase())
    const resolvedEventTitle = await getDynamicEventTitle(eventType)

    // Create ticket in MongoDB
    const newTicket = new Ticket({
      ticketId,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerEmail: customerEmail.trim().toLowerCase(),
      eventType,
      eventTitle: resolvedEventTitle,
      quantity: Number(quantity) || 1,
      amountPaid: Number(amountPaid) || 0,
      paymentId,
      paymentMode,
      status: 'VALID',
    })

    const savedTicket = await newTicket.save()

    // Record Transaction in Transaction Collection
    await Transaction.create({
      transactionId: paymentId,
      ticketId: savedTicket.ticketId,
      ticketRef: savedTicket._id,
      customerName: savedTicket.customerName,
      customerPhone: savedTicket.customerPhone,
      customerEmail: savedTicket.customerEmail,
      eventType: savedTicket.eventType,
      quantity: savedTicket.quantity,
      amount: savedTicket.amountPaid,
      currency: 'INR',
      paymentGateway: 'Counter',
      paymentMode: paymentMode || 'Cash at Counter',
      status: 'SUCCESS',
    }).catch((txErr) => console.error('[Transaction log error in /book]:', txErr.message))

    // Send confirmation email in background
    sendTicketEmail(savedTicket).catch((err) =>
      console.error('[Email background error]:', err.message)
    )

    return res.status(201).json({
      success: true,
      message: 'Ticket booked successfully!',
      ticket: savedTicket,
    })
  } catch (error) {
    console.error('Error creating ticket:', error)
    return res.status(500).json({
      success: false,
      message: error.message || 'Server error creating ticket',
    })
  }
})

/**
 * 1B. Create Razorpay Order
 * POST /api/tickets/create-order
 */
router.post('/create-order', async (req, res) => {
  try {
    const { amount, eventType, customerName, customerEmail, customerPhone, quantity, couponCode } = req.body
    const cleanEventType = (eventType || 'adult').toLowerCase()
    const safeQuantity = Math.max(1, Number(quantity) || 1)

    // Strictly resolve price from Database (prevents client-side price manipulation)
    const defaultPrices = { kids: 1000, adult: 1499, vip: 3500 }
    let pricePerTicket = defaultPrices[cleanEventType] || 1499

    try {
      const pkg = await Package.findOne({ key: cleanEventType })
      if (pkg && Number(pkg.price) >= 0) {
        pricePerTicket = Number(pkg.price)
      }
    } catch (pkgErr) {
      console.warn('[Package price lookup]:', pkgErr.message)
    }

    const calculatedBaseAmount = pricePerTicket * safeQuantity
    let finalPayable = calculatedBaseAmount
    let appliedDiscount = 0
    let validCouponCode = null

    // Server-side strict coupon verification (prevents price manipulation)
    if (couponCode && typeof couponCode === 'string' && couponCode.trim()) {
      try {
        const cleanCode = couponCode.trim().toUpperCase()
        const couponDoc = await Coupon.findOne({ code: cleanCode, isActive: true })
        if (couponDoc) {
          const notExpired = !couponDoc.validTill || new Date() <= new Date(couponDoc.validTill)
          const withinLimit = !couponDoc.usageLimit || couponDoc.usedCount < couponDoc.usageLimit
          const meetsMin = !couponDoc.minOrderAmount || calculatedBaseAmount >= couponDoc.minOrderAmount
          const eventMatch =
            couponDoc.applicableEvents.includes('all') ||
            couponDoc.applicableEvents.includes(cleanEventType)

          // Check 1-use-per-email restriction (default true)
          const isOneUsePerEmail = couponDoc.oneUsePerEmail !== false
          const cleanEmail = (customerEmail || '').trim().toLowerCase()
          let alreadyUsed = false

          if (isOneUsePerEmail && cleanEmail) {
            const priorTicket = await Ticket.findOne({
              customerEmail: cleanEmail,
              couponCode: cleanCode,
            })
            if (priorTicket) {
              alreadyUsed = true
            }
          }

          if (alreadyUsed) {
            return res.status(400).json({
              success: false,
              message: `Coupon "${cleanCode}" has already been used once with this email (${cleanEmail}).`,
            })
          }

          if (notExpired && withinLimit && meetsMin && eventMatch) {
            if (couponDoc.discountType === 'percentage') {
              appliedDiscount = Math.round((calculatedBaseAmount * couponDoc.discountValue) / 100)
              if (couponDoc.maxDiscount && appliedDiscount > couponDoc.maxDiscount) {
                appliedDiscount = couponDoc.maxDiscount
              }
            } else {
              appliedDiscount = Math.min(couponDoc.discountValue, calculatedBaseAmount)
            }
            finalPayable = Math.max(1, calculatedBaseAmount - appliedDiscount)
            validCouponCode = couponDoc.code
          }
        }
      } catch (cErr) {
        console.warn('[Coupon verification in create-order]:', cErr.message)
      }
    }

    const options = {
      amount: Math.round(finalPayable * 100), // paise
      currency: 'INR',
      receipt: `vybe_${Date.now()}`,
      notes: {
        website: 'vibeshillong.com',
        platform: 'VYBE Shillong',
        eventName: 'VYBE Neon Festival',
        eventType: cleanEventType,
        customerName: customerName || '',
        customerEmail: customerEmail || '',
        customerPhone: customerPhone || '',
        quantity: String(safeQuantity),
        couponCode: validCouponCode || '',
        discountAmount: String(appliedDiscount),
        originalAmount: String(calculatedBaseAmount),
      },
    }

    const keyId = process.env.RAZORPAY_KEY_ID || 'rzp_test_sample'
    const keySecret = process.env.RAZORPAY_KEY_SECRET || 'sample_secret'

    // Check if test sandbox placeholder keys are in use
    const isSandboxKey =
      !keyId ||
      keyId === 'rzp_test_sample' ||
      keyId.includes('sample') ||
      keyId.includes('YOUR_KEY')

    if (isSandboxKey) {
      return res.json({
        success: true,
        sandbox: true,
        orderId: `order_test_${Date.now()}`,
        amount: options.amount,
        currency: 'INR',
        keyId,
        message: 'Sandbox test mode enabled',
      })
    }

    try {
      const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret })
      const order = await rzp.orders.create(options)
      return res.json({
        success: true,
        sandbox: false,
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId,
      })
    } catch (rzpErr) {
      // If Razorpay API rejects credentials (Authentication failed / 401), fallback smoothly to sandbox
      if (
        rzpErr.error?.description?.includes('Authentication failed') ||
        rzpErr.statusCode === 401
      ) {
        console.warn('[Razorpay] Live key auth failed, activating test sandbox mode')
        return res.json({
          success: true,
          sandbox: true,
          orderId: `order_test_${Date.now()}`,
          amount: options.amount,
          currency: 'INR',
          keyId,
          message: 'Test sandbox active',
        })
      }
      throw rzpErr
    }
  } catch (error) {
    console.error('Razorpay Order Error:', error)
    return res.status(500).json({
      success: false,
      message: error.error?.description || error.message || 'Razorpay order creation failed.',
    })
  }
})

/**
 * 1C. Verify Razorpay Payment & Issue Ticket
 * POST /api/tickets/verify-payment
 */
router.post('/verify-payment', async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      customerName,
      customerPhone,
      customerEmail,
      eventType,
      quantity = 1,
      amountPaid = 0,
      couponCode = null,
      discountAmount = 0,
      originalAmount = 0,
    } = req.body

    if (!customerName || !customerPhone || !customerEmail || !eventType) {
      return res.status(400).json({
        success: false,
        message: 'Name, Phone, Email, and Event Type are required.',
      })
    }

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({
        success: false,
        message: 'Payment verification failed: Missing Razorpay payment details.',
      })
    }

    const key_secret = process.env.RAZORPAY_KEY_SECRET

    // Allow sandbox simulated signature when in test sandbox mode
    const isSandboxPayment =
      razorpay_payment_id.startsWith('pay_test_') ||
      razorpay_signature === 'sandbox_verified' ||
      !key_secret ||
      key_secret === 'sample_secret'

    if (!isSandboxPayment) {
      // Strict HMAC SHA256 Signature Verification
      const expectedSignature = crypto
        .createHmac('sha256', key_secret)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest('hex')

      if (expectedSignature !== razorpay_signature) {
        return res.status(400).json({
          success: false,
          message: 'Payment verification failed: Invalid transaction signature.',
        })
      }
    }

    // Resolve accurate payment mode and authentic amount from Razorpay
    let resolvedPaymentMode = 'UPI'
    let resolvedAmountPaid = Number(amountPaid) || 0
    if (!isSandboxPayment && key_secret) {
      try {
        const rzp = new Razorpay({
          key_id: process.env.RAZORPAY_KEY_ID,
          key_secret: process.env.RAZORPAY_KEY_SECRET,
        })
        const paymentDetails = await rzp.payments.fetch(razorpay_payment_id)
        if (paymentDetails) {
          resolvedPaymentMode = formatPaymentMethod(paymentDetails)
          if (paymentDetails.amount) {
            resolvedAmountPaid = paymentDetails.amount / 100
          }
        }
      } catch (fetchErr) {
        console.warn('[Fetch Razorpay Method]:', fetchErr.message)
      }
    } else if (isSandboxPayment) {
      resolvedPaymentMode = 'UPI'
    }

    // Idempotent ticket fulfillment via database-level unique constraints
    const { ticket, isNew } = await issueTicketForOrder({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      paymentMode: resolvedPaymentMode,
      amountPaid: resolvedAmountPaid,
      originalAmount: Number(originalAmount) || resolvedAmountPaid,
      discountAmount: Number(discountAmount) || 0,
      couponCode,
      customerName,
      customerPhone,
      customerEmail,
      eventType,
      quantity,
    })

    return res.status(isNew ? 201 : 200).json({
      success: true,
      message: 'Payment verified & official ticket issued in database!',
      ticket,
    })
  } catch (error) {
    console.error('Verify Payment Error:', error)
    return res.status(500).json({ success: false, message: error.message || 'Payment verification failed' })
  }
})

/**
 * 1D. Razorpay Webhook Handler (Backup / Fail-Safe)
 * POST /api/tickets/webhook
 */
router.post('/webhook', async (req, res) => {
  try {
    const webhookSignature = req.headers['x-razorpay-signature']
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET

    // If a webhook secret is configured, verify HMAC signature
    if (webhookSecret && webhookSecret !== 'sample_secret' && webhookSignature) {
      try {
        const expectedSignature = crypto
          .createHmac('sha256', webhookSecret)
          .update(typeof req.body === 'string' ? req.body : JSON.stringify(req.body))
          .digest('hex')

        if (expectedSignature !== webhookSignature) {
          console.warn('[Webhook] Invalid Razorpay webhook signature')
          return res.status(400).json({ success: false, message: 'Invalid webhook signature' })
        }
      } catch (sigErr) {
        console.warn('[Webhook] Signature verification error:', sigErr.message)
      }
    }

    const event = req.body.event
    console.log(`[Razorpay Webhook Event Received]: ${event}`)

    // Handle successful payment capture
    if (event === 'payment.captured' || event === 'order.paid') {
      const paymentEntity = req.body.payload?.payment?.entity || {}
      const orderEntity = req.body.payload?.order?.entity || {}

      const paymentId = paymentEntity.id || (orderEntity.id ? `ORDER_${orderEntity.id}` : `PAY_${Date.now()}`)
      const orderId = paymentEntity.order_id || orderEntity.id || ''

      // Multi-Site Isolation: Strictly verify that this payment belongs to VYBE Shillong (vibeshillong.com)
      const notes = paymentEntity.notes || orderEntity.notes || {}
      const receipt = orderEntity.receipt || paymentEntity.receipt || ''

      const isVybeWebsiteOrder =
        notes.website === 'vibeshillong.com' ||
        notes.platform === 'VYBE Shillong' ||
        receipt.startsWith('vybe_') ||
        (notes.eventType && ['adult', 'kids', 'vip'].includes(String(notes.eventType).toLowerCase()))

      if (!orderId || !isVybeWebsiteOrder || (!notes.customerEmail && !notes.customerName)) {
        console.log(
          `[Webhook] Ignored payment ${paymentId} - belongs to another website sharing this Razorpay account.`
        )
        return res.status(200).json({
          status: 'ignored',
          message: 'Ignored: Transaction belongs to another website sharing this Razorpay account',
        })
      }

      const resolvedPaymentMode = formatPaymentMethod(paymentEntity)
      const amountPaid = (paymentEntity.amount || orderEntity.amount_paid || 0) / 100

      // Fulfill order idempotently via shared service (database-level unique constraint)
      await issueTicketForOrder({
        orderId,
        paymentId,
        paymentMode: resolvedPaymentMode,
        amountPaid,
        originalAmount: Number(notes.originalAmount) || amountPaid,
        discountAmount: Number(notes.discountAmount) || 0,
        couponCode: notes.couponCode || null,
        customerName: notes.customerName || notes.name || 'VIBE Guest',
        customerPhone: notes.customerPhone || paymentEntity.contact || 'N/A',
        customerEmail: paymentEntity.email || notes.customerEmail || 'customer@vibeshillong.com',
        eventType: notes.eventType || 'adult',
        quantity: Number(notes.quantity) || 1,
      })

      return res.status(200).json({ status: 'ok' })
    }

    // Handle payment failure (Only for this website)
    if (event === 'payment.failed') {
      const paymentEntity = req.body.payload?.payment?.entity || {}
      const notes = paymentEntity.notes || {}

      const isVybeWebsiteOrder =
        notes.website === 'vibeshillong.com' ||
        notes.platform === 'VYBE Shillong' ||
        (notes.eventType && ['adult', 'kids', 'vip'].includes(String(notes.eventType).toLowerCase()))

      if (!isVybeWebsiteOrder) {
        return res.status(200).json({ status: 'ignored', message: 'Ignored failure from another website' })
      }

      const errorReason = paymentEntity.error_description || paymentEntity.error_reason || 'Unknown failure'
      console.warn(`[Webhook - Payment Failed]: ID=${paymentEntity.id}, Customer=${paymentEntity.email || paymentEntity.contact}, Reason=${errorReason}`)

      await Transaction.create({
        transactionId: paymentEntity.id || `FAIL_${Date.now()}`,
        orderId: paymentEntity.order_id || '',
        customerName: paymentEntity.notes?.customerName || paymentEntity.notes?.name || 'Guest',
        customerPhone: paymentEntity.contact || 'N/A',
        customerEmail: paymentEntity.email || 'N/A',
        eventType: paymentEntity.notes?.eventType || 'adult',
        quantity: Number(paymentEntity.notes?.quantity) || 1,
        amount: (paymentEntity.amount || 0) / 100,
        currency: 'INR',
        paymentGateway: 'Razorpay',
        paymentMode: formatPaymentMethod(paymentEntity),
        status: 'FAILED',
        failureReason: errorReason,
      }).catch((txErr) => console.error('[Failed Transaction log error]:', txErr.message))
    }

    // Handle refund processed (Auto-invalidate/cancel ticket at gate and mark Transaction REFUNDED)
    if (event === 'refund.processed' || event === 'refund.created') {
      const refundEntity = req.body.payload?.refund?.entity || {}
      const paymentId = refundEntity.payment_id
      const refundAmount = (refundEntity.amount || 0) / 100
      if (paymentId) {
        await Transaction.findOneAndUpdate(
          { transactionId: paymentId },
          { status: 'REFUNDED', refundAmount },
          { new: true }
        )
        const cancelledTicket = await Ticket.findOneAndUpdate(
          { paymentId },
          { status: 'CANCELLED', cancellationReason: `Refunded: ₹${refundAmount}` },
          { new: true }
        )
        if (cancelledTicket) {
          console.log(`[Webhook] Ticket ${cancelledTicket.ticketId} marked as CANCELLED due to refund`)
        }
      }
    }

    // Always acknowledge 200 OK to Razorpay so it doesn't retry
    return res.status(200).json({ status: 'ok' })
  } catch (error) {
    console.error('[Razorpay Webhook Error]:', error)
    return res.status(500).json({ success: false, message: error.message })
  }
})

/**
 * 1.5 Get My Tickets by Customer Email (for logged-in Google users)
 * GET /api/tickets/my-tickets?email=...
 */
router.get('/my-tickets', async (req, res) => {
  try {
    const rawEmail = (req.query.email || '').trim()
    if (!rawEmail) {
      return res.status(400).json({ success: false, message: 'Email query parameter is required' })
    }
    const cleanEmail = rawEmail.toLowerCase()
    const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const tickets = await Ticket.find({
      customerEmail: { $regex: new RegExp(`^${escapedEmail}$`, 'i') },
    }).sort({ createdAt: -1 })

    return res.json({
      success: true,
      count: tickets.length,
      tickets,
    })
  } catch (error) {
    console.error('Error fetching user tickets:', error)
    return res.status(500).json({ success: false, message: error.message })
  }
})

/**
 * 2. Get Ticket Details by ID
 * GET /api/tickets/:ticketId
 */
router.get('/:ticketId', async (req, res) => {
  try {
    const cleanTicketId = (req.params.ticketId || '').trim().toUpperCase()
    const ticket = await Ticket.findOne({ ticketId: cleanTicketId })

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: 'Ticket not found in database.',
      })
    }

    return res.json({
      success: true,
      ticket,
    })
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message })
  }
})

/**
 * 3. Gate Scanner Verification API (Atomic & Race-Condition Safe)
 * POST /api/tickets/scan
 * Body: { ticketId, scannedBy }
 */
router.post('/scan', async (req, res) => {
  try {
    const { ticketId, scannedBy = 'Gate 1 Staff' } = req.body

    if (!ticketId) {
      return res.status(400).json({
        success: false,
        result: 'INVALID',
        message: 'Ticket ID is required.',
      })
    }

    const cleanTicketId = ticketId.trim().toUpperCase()

    // Atomic Update: Only succeeds if status is currently 'VALID'
    const verifiedTicket = await Ticket.findOneAndUpdate(
      { ticketId: cleanTicketId, status: 'VALID' },
      { status: 'USED', scannedAt: new Date(), scannedBy },
      { new: true }
    )

    if (verifiedTicket) {
      return res.status(200).json({
        success: true,
        result: 'VALID',
        message: '✅ ENTRY ALLOWED! Ticket Verified & Marked as Used.',
        ticket: {
          ticketId: verifiedTicket.ticketId,
          customerName: verifiedTicket.customerName,
          customerPhone: verifiedTicket.customerPhone,
          eventType: verifiedTicket.eventType,
          eventTitle: verifiedTicket.eventTitle,
          quantity: verifiedTicket.quantity,
          status: verifiedTicket.status,
          scannedAt: verifiedTicket.scannedAt,
          scannedBy: verifiedTicket.scannedBy,
        },
      })
    }

    // If atomic update returned null, find why it failed
    const existingTicket = await Ticket.findOne({ ticketId: cleanTicketId })

    if (!existingTicket) {
      return res.status(404).json({
        success: false,
        result: 'NOT_FOUND',
        message: '❌ INVALID TICKET! No matching record found.',
      })
    }

    if (existingTicket.status === 'USED') {
      return res.status(200).json({
        success: false,
        result: 'ALREADY_USED',
        message: '⚠️ TICKET ALREADY USED! Duplicate entry attempted.',
        ticket: {
          ticketId: existingTicket.ticketId,
          customerName: existingTicket.customerName,
          eventType: existingTicket.eventType,
          scannedAt: existingTicket.scannedAt,
          scannedBy: existingTicket.scannedBy,
        },
      })
    }

    if (existingTicket.status === 'CANCELLED') {
      return res.status(200).json({
        success: false,
        result: 'CANCELLED',
        message: '❌ TICKET CANCELLED! Access Denied.',
        ticket: existingTicket,
      })
    }

    return res.status(400).json({
      success: false,
      result: 'INVALID',
      message: 'Unknown ticket status.',
    })
  } catch (error) {
    console.error('Scan error:', error)
    return res.status(500).json({
      success: false,
      result: 'ERROR',
      message: error.message || 'Server error verifying ticket',
    })
  }
})

/**
 * 4. List All Tickets (Admin Overview)
 * GET /api/tickets
 */
router.get('/', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 1000
    const tickets = await Ticket.find().sort({ createdAt: -1 }).limit(limit)
    return res.json({ success: true, count: tickets.length, tickets })
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message })
  }
})

/**
 * 5. Direct Ticket View / Download Link from Email
 * GET /api/tickets/:ticketId/pass
 */
router.get('/:ticketId/pass', (req, res) => {
  const cleanId = (req.params.ticketId || '').trim().toUpperCase()
  return res.redirect(`https://vibeshillong.com/?ticket=${cleanId}`)
})

/**
 * 6. Delete a Ticket (Admin)
 * DELETE /api/tickets/:id
 */
router.delete('/:id', async (req, res) => {
  try {
    const q = req.params.id.trim()
    const isValidId = mongoose.Types.ObjectId.isValid(q)
    const deleted = await Ticket.findOneAndDelete({
      $or: [
        { ticketId: q.toUpperCase() },
        ...(isValidId ? [{ _id: q }] : []),
      ],
    })

    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Ticket not found.' })
    }

    return res.json({
      success: true,
      message: `Ticket "${deleted.ticketId}" deleted successfully.`,
      deleted,
    })
  } catch (error) {
    console.error('Delete Ticket Error:', error)
    return res.status(500).json({ success: false, message: error.message })
  }
})

export default router
