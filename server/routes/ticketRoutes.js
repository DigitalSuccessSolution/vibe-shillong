import express from 'express'
import mongoose from 'mongoose'
import crypto from 'crypto'
import Ticket from '../models/Ticket.js'
import Transaction from '../models/Transaction.js'
import { PaymentValidationError, resolvePassPackage } from '../services/pricingService.js'
import {
  generateUniqueTicketId,
  getDynamicEventTitle,
  dispatchSingleTicketEmail,
  createRazorpayOrder,
  verifyAndFulfillRazorpayPayment,
  processRazorpayWebhook,
} from '../services/ticketService.js'

const router = express.Router()

function handleRouteError(res, error, fallbackMessage) {
  if (error instanceof PaymentValidationError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    })
  }
  console.error(fallbackMessage, error)
  return res.status(500).json({
    success: false,
    message: error.error?.description || error.message || fallbackMessage,
  })
}

/**
 * 0. Secure Admin & Staff Gate Scanner Login
 * POST /api/tickets/admin-login
 */
router.post('/admin-login', (req, res) => {
  try {
    const { username, password } = req.body || {}
    const cleanUser = (username || '').trim()
    const cleanPass = (password || '').trim()

    const validUser = (process.env.ADMIN_USER || '').trim()
    const validPass = (process.env.ADMIN_PASS || '').trim()

    if (!validUser || !validPass) {
      return res.status(500).json({
        success: false,
        message: 'Admin credentials are not configured on the server.',
      })
    }

    if (!cleanUser || !cleanPass) {
      return res.status(400).json({
        success: false,
        message: 'Username and password are required',
      })
    }

    if (cleanUser === validUser && cleanPass === validPass) {
      const sessionToken = crypto
        .createHmac('sha256', validPass)
        .update(`${cleanUser}_${Date.now()}_${crypto.randomBytes(8).toString('hex')}`)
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

/**
 * 1. Book / Issue a Counter Ticket (Admin Manual Entry)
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
      amountPaid,
      paymentId,
      paymentMode = 'Cash at Counter',
    } = req.body

    if (!customerName || !customerPhone || !customerEmail || !eventType) {
      return res.status(400).json({
        success: false,
        message: 'Name, Phone, Email, and Event Type are required.',
      })
    }

    const rawPaymentId = String(paymentId || '').trim()
    const isPlaceholderPayment = !rawPaymentId || rawPaymentId === 'OFFLINE_OR_MANUAL' || rawPaymentId === 'NONE'
    const resolvedPaymentId = isPlaceholderPayment
      ? `COUNTER_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
      : rawPaymentId

    // Prevent accidental double counter submission with same paymentId
    if (!isPlaceholderPayment) {
      const existing = await Ticket.findOne({ paymentId: resolvedPaymentId })
      if (existing) {
        return res.status(200).json({
          success: true,
          message: 'Counter ticket already recorded!',
          ticket: existing,
        })
      }
    }

    const { cleanKey, unitPrice } = await resolvePassPackage(eventType)
    const safeQuantity = Math.max(1, parseInt(quantity, 10) || 1)
    const parsedAmount = Number(amountPaid)
    const resolvedAmountPaid =
      amountPaid !== undefined && amountPaid !== '' && Number.isFinite(parsedAmount)
        ? Math.max(0, parsedAmount)
        : unitPrice * safeQuantity

    const ticketId = await generateUniqueTicketId(cleanKey.toUpperCase())
    const resolvedEventTitle = await getDynamicEventTitle(cleanKey)

    const newTicket = new Ticket({
      ticketId,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerEmail: customerEmail.trim().toLowerCase(),
      eventType: cleanKey,
      eventTitle: resolvedEventTitle,
      quantity: safeQuantity,
      amountPaid: resolvedAmountPaid,
      paymentId: resolvedPaymentId,
      paymentMode,
      status: 'VALID',
    })

    const savedTicket = await newTicket.save()

    await Transaction.create({
      transactionId: resolvedPaymentId,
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

    await dispatchSingleTicketEmail(savedTicket._id)

    return res.status(201).json({
      success: true,
      message: 'Ticket booked successfully!',
      ticket: savedTicket,
    })
  } catch (error) {
    return handleRouteError(res, error, 'Error creating counter ticket:')
  }
})

/**
 * 1B. Create Razorpay Order
 * POST /api/tickets/create-order
 */
router.post('/create-order', async (req, res) => {
  try {
    const orderResult = await createRazorpayOrder(req.body || {})
    return res.json({
      success: true,
      ...orderResult,
    })
  } catch (error) {
    return handleRouteError(res, error, 'Razorpay Order Error:')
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
    } = req.body || {}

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

    const { ticket, isNew } = await verifyAndFulfillRazorpayPayment(req.body)

    return res.status(isNew ? 201 : 200).json({
      success: true,
      message: 'Payment verified & official ticket issued in database!',
      ticket,
    })
  } catch (error) {
    return handleRouteError(res, error, 'Verify Payment Error:')
  }
})

/**
 * 1D. Razorpay Webhook Handler (Backup / Fail-Safe)
 * POST /api/tickets/webhook
 */
router.post('/webhook', async (req, res) => {
  try {
    const result = await processRazorpayWebhook({
      rawBody: req.rawBody,
      body: req.body,
      signature: req.headers['x-razorpay-signature'],
    })
    return res.status(200).json(result)
  } catch (error) {
    return handleRouteError(res, error, '[Razorpay Webhook Error]:')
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
