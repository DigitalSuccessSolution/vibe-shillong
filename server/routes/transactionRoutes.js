import express from 'express'
import mongoose from 'mongoose'
import Razorpay from 'razorpay'
import Transaction from '../models/Transaction.js'
import Ticket from '../models/Ticket.js'
import Order from '../models/Order.js'
import Package from '../models/Package.js'
import Coupon from '../models/Coupon.js'

const router = express.Router()

// Guard: Check if MongoDB is ready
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
 * 1. List All Transactions (VYBE Shillong Events)
 * GET /api/transactions
 */
router.get('/', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 1000
    const knownKeys = await Package.distinct('key')
    const websiteFilter = {
      $or: [
        { ticketRef: { $ne: null } },
        { ticketId: { $type: 'string', $gt: '' } },
        { orderId: { $type: 'string', $gt: '' } },
        ...(knownKeys.length > 0 ? [{ eventType: { $in: knownKeys } }] : []),
      ],
    }
    const transactions = await Transaction.find(websiteFilter).sort({ createdAt: -1 }).limit(limit)

    // Calculate Summary Metrics
    const totalTransactions = transactions.length
    const successfulTx = transactions.filter((t) => t.status === 'SUCCESS')
    const totalRevenue = successfulTx.reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
    const totalRefunded = transactions
      .filter((t) => t.status === 'REFUNDED')
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
    const failedCount = transactions.filter((t) => t.status === 'FAILED').length

    return res.json({
      success: true,
      count: totalTransactions,
      metrics: {
        totalRevenue,
        totalOrders: successfulTx.length,
        totalRefunded,
        failedCount,
      },
      transactions,
    })
  } catch (error) {
    console.error('List Transactions Error:', error)
    return res.status(500).json({ success: false, message: error.message })
  }
})

/**
 * 2. Get Single Transaction by ID
 * GET /api/transactions/:id
 */
router.get('/:id', async (req, res) => {
  try {
    const q = req.params.id.trim()
    const tx = await Transaction.findOne({
      $or: [{ transactionId: q }, { ticketId: q }, { orderId: q }],
    }).populate('ticketRef')

    if (!tx) {
      return res.status(404).json({ success: false, message: 'Transaction not found' })
    }

    return res.json({ success: true, transaction: tx })
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message })
  }
})

/**
 * 3. Process Refund for a Transaction
 * POST /api/transactions/:id/refund
 */
router.post('/:id/refund', async (req, res) => {
  try {
    const q = req.params.id.trim()
    const isValidId = mongoose.Types.ObjectId.isValid(q)
    const tx = await Transaction.findOne({
      $or: [
        { transactionId: q },
        { ticketId: q },
        ...(isValidId ? [{ _id: q }] : []),
      ],
    })

    if (!tx) {
      return res.status(404).json({ success: false, message: 'Transaction not found.' })
    }

    if (tx.status === 'REFUNDED') {
      return res.status(400).json({ success: false, message: 'Transaction is already marked as refunded.' })
    }

    const { refundReason = 'Refunded by Admin / Customer Request' } = req.body || {}
    const refundAmount = Number(tx.amount) || 0

    // If it's a live Razorpay transaction, process refund via Razorpay API first (fail-loud if rejected)
    if (
      tx.paymentGateway === 'Razorpay' &&
      tx.transactionId &&
      tx.transactionId.startsWith('pay_') &&
      !tx.transactionId.startsWith('pay_test_')
    ) {
      const keyId = process.env.RAZORPAY_KEY_ID
      const keySecret = process.env.RAZORPAY_KEY_SECRET
      if (!keyId || !keySecret || keyId.includes('sample')) {
        return res.status(500).json({
          success: false,
          message: 'Razorpay credentials missing on server; cannot execute live refund.',
        })
      }

      const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret })
      try {
        await rzp.payments.refund(tx.transactionId, {
          amount: Math.round(refundAmount * 100),
          notes: { reason: refundReason },
        })
        console.log(`[Razorpay Refund]: Processed refund of ₹${refundAmount} for ${tx.transactionId}`)
      } catch (rzpErr) {
        // Verify whether the payment was already refunded on Razorpay Dashboard
        const paymentState = await rzp.payments.fetch(tx.transactionId).catch(() => null)
        if (!paymentState || paymentState.status !== 'refunded') {
          return res.status(502).json({
            success: false,
            message: `Razorpay refund failed: ${rzpErr.error?.description || rzpErr.message}`,
          })
        }
      }
    }

    // Update Transaction in DB
    tx.status = 'REFUNDED'
    tx.refundAmount = refundAmount
    tx.failureReason = `Refunded: ${refundReason}`
    await tx.save()

    // Invalidate and cancel Ticket at gate + release coupon slot + sync Order state
    if (tx.ticketId) {
      const previouslyActiveTicket = await Ticket.findOneAndUpdate(
        { ticketId: tx.ticketId, status: { $ne: 'CANCELLED' } },
        {
          $set: {
            status: 'CANCELLED',
            cancellationReason: `Refunded ₹${refundAmount} (${refundReason})`,
            cancelledAt: new Date(),
          },
        }
      )
      if (previouslyActiveTicket) {
        if (previouslyActiveTicket.couponCode) {
          await Coupon.findOneAndUpdate(
            { code: previouslyActiveTicket.couponCode, usedCount: { $gt: 0 } },
            { $inc: { usedCount: -1 } }
          ).catch(() => {})
        }
        console.log(`[Refund] Ticket ${previouslyActiveTicket.ticketId} marked as CANCELLED at gate`)
      }
    }

    if (tx.orderId) {
      await Order.updateOne({ orderId: tx.orderId }, { $set: { status: 'REFUNDED' } })
    }

    return res.json({
      success: true,
      message: `Transaction of ₹${refundAmount.toLocaleString('en-IN')} marked as REFUNDED. Ticket pass has been cancelled for gate entry.`,
      transaction: tx,
    })
  } catch (error) {
    console.error('Process Refund Error:', error)
    return res.status(500).json({ success: false, message: error.message || 'Refund failed' })
  }
})

/**
 * 4. Delete a Transaction (Admin)
 * DELETE /api/transactions/:id
 */
router.delete('/:id', async (req, res) => {
  try {
    const q = req.params.id.trim()
    const isValidId = mongoose.Types.ObjectId.isValid(q)
    const deleted = await Transaction.findOneAndDelete({
      $or: [
        { transactionId: q },
        ...(isValidId ? [{ _id: q }] : []),
      ],
    })

    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Transaction not found.' })
    }

    return res.json({
      success: true,
      message: `Transaction "${deleted.transactionId}" deleted successfully.`,
      deleted,
    })
  } catch (error) {
    console.error('Delete Transaction Error:', error)
    return res.status(500).json({ success: false, message: error.message })
  }
})

export default router
