/**
 * Meta Pixel Standard Event Tracking Utility
 * Safely tracks standard Meta Pixel e-commerce events (InitiateCheckout, Purchase, AddToCart, PageView)
 * Ensures standard parameter compliance (currency: 'INR', content_type: 'product', valid numeric values)
 */

const trackedPurchases = new Set()

export const trackMetaEvent = (eventName, params = {}) => {
  if (typeof window === 'undefined') return

  if (window.fbq) {
    try {
      window.fbq('track', eventName, params)
      if (import.meta.env?.DEV) {
        console.log(`[Meta Pixel]: Tracked ${eventName}`, params)
      }
    } catch (err) {
      console.warn(`[Meta Pixel Error on ${eventName}]:`, err)
    }
  } else {
    // If fbq hasn't loaded yet, retry in 500ms
    setTimeout(() => {
      if (window.fbq) {
        try {
          window.fbq('track', eventName, params)
          if (import.meta.env?.DEV) {
            console.log(`[Meta Pixel Retried]: Tracked ${eventName}`, params)
          }
        } catch {}
      }
    }, 500)
  }
}

/**
 * Track InitiateCheckout Event
 * Triggered when customer clicks "Proceed to Pay" or Razorpay order is opened
 */
export const trackMetaInitiateCheckout = ({
  value = 0,
  contentName = 'Neon Festival Pass',
  eventKey = 'adult',
  quantity = 1,
}) => {
  trackMetaEvent('InitiateCheckout', {
    value: Number(value) || 0,
    currency: 'INR',
    content_name: contentName,
    content_category: 'Event Ticket Pass',
    content_ids: [eventKey],
    content_type: 'product',
    num_items: Number(quantity) || 1,
  })
}

/**
 * Track Purchase Event
 * Triggered when payment is successfully verified and ticket is issued
 * Includes automatic deduplication by ticketId to prevent duplicate reporting
 */
export const trackMetaPurchase = ({
  value = 0,
  contentName = 'Neon Festival Pass',
  ticketId = '',
  eventKey = 'adult',
  quantity = 1,
}) => {
  const storageKey = ticketId ? `meta_purchased_${ticketId}` : ''
  if (ticketId && trackedPurchases.has(ticketId)) {
    return
  }
  try {
    if (storageKey && typeof sessionStorage !== 'undefined' && sessionStorage.getItem(storageKey)) {
      trackedPurchases.add(ticketId)
      return
    }
  } catch {}

  if (ticketId) {
    trackedPurchases.add(ticketId)
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(storageKey, '1')
      }
    } catch {}
  }

  trackMetaEvent('Purchase', {
    value: Number(value) || 0,
    currency: 'INR',
    content_name: contentName,
    content_type: 'product',
    content_ids: [ticketId || eventKey || 'VIBE_PASS'],
    num_items: Number(quantity) || 1,
  })
}
