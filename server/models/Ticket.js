import mongoose from 'mongoose'

const ticketSchema = new mongoose.Schema(
  {
    ticketId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    customerName: {
      type: String,
      required: true,
      trim: true,
    },
    customerPhone: {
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
    eventType: {
      type: String,
      required: true,
      trim: true,
    },
    eventTitle: {
      type: String,
      default: 'Neon Festival Pass',
    },
    quantity: {
      type: Number,
      default: 1,
      min: 1,
    },
    amountPaid: {
      type: Number,
      required: true,
    },
    originalAmount: {
      type: Number,
      default: 0,
    },
    discountAmount: {
      type: Number,
      default: 0,
    },
    couponCode: {
      type: String,
      default: null,
      trim: true,
      uppercase: true,
    },
    paymentId: {
      type: String,
      default: 'OFFLINE_OR_MANUAL',
    },
    paymentMode: {
      type: String,
      default: 'Online UPI',
    },
    orderId: {
      type: String,
    },
    // Gate validation status: VALID -> USED
    status: {
      type: String,
      enum: ['VALID', 'USED', 'CANCELLED'],
      default: 'VALID',
      index: true,
    },
    scannedAt: {
      type: Date,
      default: null,
    },
    scannedBy: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
)

// Strict unique constraint: One ticket record per Razorpay order ID
ticketSchema.index(
  { orderId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      orderId: { $type: 'string', $gt: '' },
    },
  }
)

// Strict unique constraint: One ticket record per online Razorpay payment ID
ticketSchema.index(
  { paymentId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      paymentId: {
        $type: 'string',
        $gt: '',
        $nin: ['OFFLINE_OR_MANUAL', 'NONE'],
      },
    },
  }
)

export default mongoose.model('Ticket', ticketSchema)
