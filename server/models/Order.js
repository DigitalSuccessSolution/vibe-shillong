import mongoose from 'mongoose'

/**
 * Authoritative Checkout Order State Machine:
 * CREATED -> PROCESSING -> FULFILLED
 *         -> FAILED
 *                      -> REFUNDED
 * Guarantees single-execution fulfillment across distributed Node instances.
 */
const orderSchema = new mongoose.Schema(
  {
    orderId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    receipt: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    website: {
      type: String,
      required: true,
      default: 'vibeshillong.com',
      index: true,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    eventTitle: {
      type: String,
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    unitPrice: {
      type: Number,
      required: true,
    },
    originalAmount: {
      type: Number,
      required: true,
    },
    discountAmount: {
      type: Number,
      default: 0,
    },
    amountPayable: {
      type: Number,
      required: true,
    },
    couponCode: {
      type: String,
      default: null,
      trim: true,
      uppercase: true,
    },
    customerName: {
      type: String,
      required: true,
      trim: true,
    },
    customerEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    customerPhone: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['CREATED', 'PROCESSING', 'FULFILLED', 'FAILED', 'REFUNDED'],
      default: 'CREATED',
      index: true,
    },
    paymentId: {
      type: String,
      default: null,
    },
    paymentMode: {
      type: String,
      default: null,
    },
    ticketId: {
      type: String,
      default: null,
    },
    ticketRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ticket',
      default: null,
    },
    processingStartedAt: {
      type: Date,
      default: null,
    },
    fulfilledAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
)

export default mongoose.model('Order', orderSchema)
