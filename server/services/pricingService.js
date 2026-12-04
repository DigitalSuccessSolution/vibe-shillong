import Coupon from '../models/Coupon.js'
import Package from '../models/Package.js'
import Ticket from '../models/Ticket.js'

/**
 * Custom domain error for predictable HTTP status mapping in routes.
 */
export class PaymentValidationError extends Error {
  constructor(message, statusCode = 400) {
    super(message)
    this.name = 'PaymentValidationError'
    this.statusCode = statusCode
  }
}

/**
 * Strictly resolves active package pricing and availability from MongoDB (single source of truth).
 * Rejects unknown or sold-out pass tiers with zero hardcoded price fallbacks.
 */
export async function resolvePassPackage(eventType) {
  const cleanKey = String(eventType || '').trim().toLowerCase()
  if (!cleanKey) {
    throw new PaymentValidationError('Event pass tier (eventType) is required.', 400)
  }

  const pkg = await Package.findOne({ key: cleanKey }).lean()
  if (!pkg) {
    throw new PaymentValidationError(`Pass tier "${cleanKey}" was not found or is no longer available.`, 400)
  }

  if (pkg.soldOut) {
    throw new PaymentValidationError(
      `${pkg.title || cleanKey.toUpperCase()} passes are currently sold out.`,
      400
    )
  }

  const unitPrice = Number(pkg.price)
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    throw new PaymentValidationError('Invalid ticket pricing configured in database.', 500)
  }

  return { pkg, cleanKey, unitPrice }
}

/**
 * Single authoritative coupon validator & discount calculator.
 * Shared across /api/coupons/validate and /api/tickets/create-order so discount rules never diverge.
 */
export async function validateAndCalculateCoupon({
  code,
  orderAmount,
  eventType = 'all',
  customerEmail = '',
  enforceMinimumFinalRupee = false,
}) {
  if (!code || typeof code !== 'string' || !code.trim()) {
    throw new PaymentValidationError('Please enter a coupon code.', 400)
  }

  const cleanCode = code.trim().toUpperCase()
  const numericAmount = Number(orderAmount)
  if (!Number.isFinite(numericAmount) || numericAmount < 0) {
    throw new PaymentValidationError('Invalid order amount for coupon calculation.', 400)
  }

  const eventKey = String(eventType || 'all').trim().toLowerCase()
  const cleanEmail = String(customerEmail || '').trim().toLowerCase()

  const coupon = await Coupon.findOne({ code: cleanCode }).lean()
  if (!coupon) {
    throw new PaymentValidationError(`Coupon "${cleanCode}" is invalid.`, 404)
  }

  if (!coupon.isActive) {
    throw new PaymentValidationError(`Coupon "${cleanCode}" is currently inactive.`, 400)
  }

  if (coupon.validTill && new Date() > new Date(coupon.validTill)) {
    throw new PaymentValidationError(`Coupon "${cleanCode}" has expired.`, 400)
  }

  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
    throw new PaymentValidationError(`Coupon "${cleanCode}" has reached its maximum usage limit.`, 400)
  }

  if (coupon.minOrderAmount && numericAmount < coupon.minOrderAmount) {
    throw new PaymentValidationError(
      `Minimum purchase of ₹${coupon.minOrderAmount.toLocaleString('en-IN')} required for coupon "${cleanCode}".`,
      400
    )
  }

  const applicable = Array.isArray(coupon.applicableEvents) ? coupon.applicableEvents : ['all']
  if (!applicable.includes('all') && !applicable.includes(eventKey)) {
    throw new PaymentValidationError(
      `Coupon "${cleanCode}" is not applicable for ${eventKey.toUpperCase()} passes.`,
      400
    )
  }

  // Only count non-cancelled tickets toward one-use-per-email limit so refunded passes don't block retry
  const isOneUsePerEmail = coupon.oneUsePerEmail !== false
  if (isOneUsePerEmail && cleanEmail) {
    const priorTicket = await Ticket.exists({
      customerEmail: cleanEmail,
      couponCode: cleanCode,
      status: { $ne: 'CANCELLED' },
    })
    if (priorTicket) {
      throw new PaymentValidationError(
        `Coupon "${cleanCode}" has already been used once with this email (${cleanEmail}).`,
        400
      )
    }
  }

  let discountAmount = 0
  if (coupon.discountType === 'percentage') {
    discountAmount = Math.round((numericAmount * coupon.discountValue) / 100)
    if (coupon.maxDiscount && discountAmount > coupon.maxDiscount) {
      discountAmount = coupon.maxDiscount
    }
  } else {
    discountAmount = Math.min(coupon.discountValue, numericAmount)
  }

  // Razorpay requires a minimum transaction of ₹1 (100 paise)
  const minPayable = enforceMinimumFinalRupee ? 1 : 0
  const finalAmount = Math.max(minPayable, numericAmount - discountAmount)
  const effectiveDiscount = Math.max(0, numericAmount - finalAmount)

  return {
    coupon: {
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      description: coupon.description,
      applicableEvents: applicable,
      minOrderAmount: coupon.minOrderAmount || 0,
      maxDiscount: coupon.maxDiscount || null,
    },
    originalAmount: numericAmount,
    discountAmount: effectiveDiscount,
    finalAmount,
  }
}

/**
 * Computes authoritative server-side order pricing strictly from MongoDB records.
 */
export async function calculateOrderPricing({ eventType, quantity, couponCode, customerEmail }) {
  const parsedQty = Number(quantity)
  if (!Number.isInteger(parsedQty) || parsedQty < 1 || parsedQty > 20) {
    throw new PaymentValidationError('Ticket quantity must be a whole number between 1 and 20.', 400)
  }

  const { pkg, cleanKey, unitPrice } = await resolvePassPackage(eventType)

  const originalAmount = unitPrice * parsedQty
  let finalPayable = originalAmount
  let appliedDiscount = 0
  let validCouponCode = null

  if (couponCode && typeof couponCode === 'string' && couponCode.trim()) {
    const couponResult = await validateAndCalculateCoupon({
      code: couponCode,
      orderAmount: originalAmount,
      eventType: cleanKey,
      customerEmail,
      enforceMinimumFinalRupee: true,
    })
    finalPayable = couponResult.finalAmount
    appliedDiscount = couponResult.discountAmount
    validCouponCode = couponResult.coupon.code
  }

  return {
    pkg,
    eventType: cleanKey,
    quantity: parsedQty,
    unitPrice,
    originalAmount,
    discountAmount: appliedDiscount,
    finalPayable: Math.max(1, finalPayable),
    couponCode: validCouponCode,
  }
}
