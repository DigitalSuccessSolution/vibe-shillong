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
      default: null,
      trim: true,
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
    cancellationReason: {
      type: String,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    emailStatus: {
      type: String,
      enum: ['PENDING', 'SENDING', 'SENT', 'FAILED'],
      default: 'PENDING',
    },
    emailMessageId: {
      type: String,
      default: null,
    },
    emailError: {
      type: String,
      default: null,
    },
    emailSentAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
)

// Strict unique constraint: One ticket record per Razorpay order ID (explicit name prevents legacy index conflict)
ticketSchema.index(
  { orderId: 1 },
  {
    name: 'uniq_ticket_order_id',
    unique: true,
    partialFilterExpression: {
      orderId: { $type: 'string', $gt: '' },
    },
  }
)

// Strict unique constraint: One ticket record per non-empty payment ID (MongoDB partial index safe)
ticketSchema.index(
  { paymentId: 1 },
  {
    name: 'uniq_ticket_payment_id',
    unique: true,
    partialFilterExpression: {
      paymentId: {
        $type: 'string',
        $gt: '',
      },
    },
  }
)

export default mongoose.model('Ticket', ticketSchema)
