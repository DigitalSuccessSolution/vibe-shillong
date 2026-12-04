import { useState, useEffect, useRef } from 'react'
import {
  CheckCircle2,
  Download,
  Calendar,
  Clock,
  MapPin,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  Copy,
  Check,
  ExternalLink,
  MessageCircle,
  Ticket as TicketIcon,
  Home,
  Loader2,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { API_BASE_URL } from '../config/api'
import { trackMetaPurchase } from '../utils/metaPixel'

function getTicketIdFromLocation() {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.search)
  return (
    params.get('ticket') ||
    params.get('ticketId') ||
    (window.location.hash.includes('ticket=')
      ? window.location.hash.split('ticket=')[1]?.split('&')[0]
      : null)
  )
}

export default function ThankYouPage({
  ticket,
  packages = [],
  onNavigateHome,
  onNavigateMyBookings,
}) {
  const urlTicketId = getTicketIdFromLocation()
  const normalizedUrlTicketId = urlTicketId ? urlTicketId.trim().toUpperCase() : null

  const [activeTicket, setActiveTicket] = useState(() => {
    if (ticket && (!normalizedUrlTicketId || ticket.ticketId?.toUpperCase() === normalizedUrlTicketId)) {
      return ticket
    }
    if (normalizedUrlTicketId) {
      return null
    }
    try {
      const cached =
        sessionStorage.getItem('last_booked_ticket') ||
        localStorage.getItem('last_booked_ticket')
      return cached ? JSON.parse(cached) : null
    } catch {
      return null
    }
  })
  const [loading, setLoading] = useState(() => {
    if (ticket && (!normalizedUrlTicketId || ticket.ticketId?.toUpperCase() === normalizedUrlTicketId)) {
      return false
    }
    if (normalizedUrlTicketId) {
      return true
    }
    try {
      const cached =
        sessionStorage.getItem('last_booked_ticket') ||
        localStorage.getItem('last_booked_ticket')
      return !cached
    } catch {
      return true
    }
  })
  const [copiedId, setCopiedId] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const ticketRef = useRef(null)

  useEffect(() => {
    if (ticket && (!normalizedUrlTicketId || ticket.ticketId?.toUpperCase() === normalizedUrlTicketId)) {
      setActiveTicket(ticket)
      setLoading(false)
      try {
        sessionStorage.setItem('last_booked_ticket', JSON.stringify(ticket))
        localStorage.setItem('last_booked_ticket', JSON.stringify(ticket))
      } catch {}
    }
  }, [ticket, normalizedUrlTicketId])

  // Extract ticket ID from URL query if ticket not passed in props (e.g. reload or direct link)
  useEffect(() => {
    if (activeTicket && (!normalizedUrlTicketId || activeTicket.ticketId?.toUpperCase() === normalizedUrlTicketId)) {
      // Fire Meta Pixel Purchase event only for confirmed non-cancelled bookings
      if (String(activeTicket.status || 'VALID').toUpperCase() !== 'CANCELLED') {
        trackMetaPurchase({
          value: activeTicket.amountPaid,
          contentName: activeTicket.eventTitle || activeTicket.eventType,
          ticketId: activeTicket.ticketId,
          eventKey: activeTicket.eventType,
          quantity: activeTicket.quantity || 1,
        })
      }
      return
    }

    const ticketIdFromUrl = normalizedUrlTicketId
    if (ticketIdFromUrl) {
      setLoading(true)
      fetch(`${API_BASE_URL}/api/tickets/${encodeURIComponent(ticketIdFromUrl)}`)
        .then((res) => res.json())
        .then((data) => {
          if (data.success && data.ticket) {
            setActiveTicket(data.ticket)
            if (String(data.ticket.status || 'VALID').toUpperCase() !== 'CANCELLED') {
              trackMetaPurchase({
                value: data.ticket.amountPaid,
                contentName: data.ticket.eventTitle || data.ticket.eventType,
                ticketId: data.ticket.ticketId,
                eventKey: data.ticket.eventType,
                quantity: data.ticket.quantity || 1,
              })
            }
          }
        })
        .catch((err) => console.error('Error fetching ticket on Thank You page:', err))
        .finally(() => setLoading(false))
    } else {
      setLoading(false)
    }
  }, [activeTicket, normalizedUrlTicketId])

  const copyTicketId = () => {
    if (!activeTicket?.ticketId) return
    navigator.clipboard.writeText(activeTicket.ticketId)
    setCopiedId(true)
    setTimeout(() => setCopiedId(false), 2000)
  }

  const handleDownload = async () => {
    if (!ticketRef.current || !activeTicket) return
    setDownloading(true)
    try {
      let html2canvas
      try {
        const proModule = await import('html2canvas-pro')
        html2canvas = proModule.default || proModule
      } catch {
        const standardModule = await import('html2canvas')
        html2canvas = standardModule.default || standardModule
      }

      const canvas = await html2canvas(ticketRef.current, {
        backgroundColor: '#0d071a',
        scale: 2,
        useCORS: true,
        logging: false,
        onclone: (clonedDoc) => {
          const printable = clonedDoc.getElementById('printable-ticket')
          if (printable) {
            printable.style.borderRadius = '0px'
            printable.style.boxShadow = 'none'
          }
        },
      })
      const link = document.createElement('a')
      link.download = `VIBE-Pass-${activeTicket.ticketId || 'Official'}.png`
      link.href = canvas.toDataURL('image/png')
      link.click()
    } catch (err) {
      console.error('Ticket download error:', err)
      window.print()
    } finally {
      setDownloading(false)
    }
  }

  // Dynamic pass attributes
  const eventTypeKey = (activeTicket?.eventType || 'adult').toLowerCase()
  const matchedPkg = packages.find((p) => p.key?.toLowerCase() === eventTypeKey)

  const passColors = {
    kids: {
      border: 'border-neon-cyan',
      glow: 'shadow-[0_0_60px_rgba(53,234,255,0.25)]',
      badge: 'bg-neon-cyan text-[#071016]',
      text: 'text-neon-cyan',
      accent: '#35eaff',
      btn: 'bg-neon-cyan hover:bg-neon-cyan/90 text-[#071016] shadow-[0_0_25px_rgba(53,234,255,0.35)]',
    },
    adult: {
      border: 'border-neon-pink',
      glow: 'shadow-[0_0_60px_rgba(255,53,196,0.25)]',
      badge: 'bg-neon-pink text-[#080612]',
      text: 'text-neon-pink',
      accent: '#ff35c4',
      btn: 'bg-neon-pink hover:bg-neon-pink/90 text-[#080612] shadow-[0_0_25px_rgba(255,53,196,0.35)]',
    },
    vip: {
      border: 'border-neon-lime',
      glow: 'shadow-[0_0_60px_rgba(200,255,61,0.25)]',
      badge: 'bg-neon-lime text-[#080612]',
      text: 'text-neon-lime',
      accent: '#c8ff3d',
      btn: 'bg-neon-lime hover:bg-neon-lime/90 text-[#080612] shadow-[0_0_25px_rgba(200,255,61,0.35)]',
    },
  }

  const currentTheme =
    matchedPkg?.color === 'cyan'
      ? passColors.kids
      : matchedPkg?.color === 'lime'
      ? passColors.vip
      : passColors.adult

  const fullPassTitle = (() => {
    if (matchedPkg?.title) return matchedPkg.title
    if (activeTicket?.eventTitle) {
      const stripped = activeTicket.eventTitle.replace(/\s*\([^)]*\)/g, '').replace(/[_-]+/g, ' ').trim()
      if (stripped) return stripped
    }
    const clean = (activeTicket?.eventType || 'adult').replace(/[_-]+/g, ' ').trim()
    return clean.toLowerCase().endsWith('pass') ? clean : `${clean} Pass`
  })()

  const rawStatus = (activeTicket?.status || 'VALID').toUpperCase()
  const isCancelled = rawStatus.includes('CANCEL') || rawStatus === 'VOID'
  const isUsed = rawStatus === 'USED'

  const timingDisplay = (() => {
    if (matchedPkg?.timing) return matchedPkg.timing
    if (activeTicket?.eventTitle) {
      const match = activeTicket.eventTitle.match(/\(([^)]+)\)/)
      if (match && match[1]) return match[1]
    }
    return eventTypeKey === 'kids' ? '12:00 PM – 7:30 PM' : '8:00 PM Onwards'
  })()

  return (
    <div className="min-h-screen bg-[#070312] text-white pt-24 pb-20 px-4 sm:px-6 relative overflow-hidden">
      {/* Background Neon Lighting Ambience */}
      <div className="absolute top-10 left-1/2 -translate-x-1/2 w-[600px] h-[350px] bg-neon-pink/15 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute top-80 right-10 w-[400px] h-[400px] bg-neon-cyan/10 rounded-full blur-[160px] pointer-events-none" />

      <div className="max-w-3xl mx-auto relative z-10">
        {/* Celebration Header */}
        <div className="text-center space-y-3 mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-emerald-500/20 border-2 border-emerald-400 text-emerald-400 shadow-[0_0_40px_rgba(52,211,153,0.35)] animate-in zoom-in duration-300">
            <CheckCircle2 size={36} className="sm:w-11 sm:h-11" />
          </div>

          <div className="space-y-1">
            <span className="text-[11px] font-mono tracking-widest uppercase font-bold text-neon-cyan">
              Payment & Pass Confirmed
            </span>
            <h1 className="font-extrabold font-space text-3xl sm:text-5xl text-white tracking-tight">
              THANK YOU,{' '}
              <span className="gradient-text uppercase">
                {activeTicket?.customerName?.split(' ')[0] || 'GUEST'}!
              </span>
            </h1>
            <p className="text-sm sm:text-base text-white/70 max-w-lg mx-auto">
              Your official festival entry pass is confirmed and active for gate scan.
              {activeTicket?.customerEmail && (
                <span className="block text-xs sm:text-sm text-neon-cyan mt-1">
                  E-Pass & receipt sent to <strong>{activeTicket.customerEmail}</strong>
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Loading Spinner if fetching from URL */}
        {loading ? (
          <div className="p-12 text-center bg-white/[0.03] border border-white/10 rounded-3xl">
            <Loader2 className="w-8 h-8 text-neon-pink animate-spin mx-auto mb-3" />
            <p className="text-xs text-white/60 font-mono">Loading your confirmed pass...</p>
          </div>
        ) : activeTicket ? (
          /* Official Visual Ticket Pass */
          <div className="space-y-6">
            <div
              ref={ticketRef}
              id="printable-ticket"
              className={`relative bg-[#0d071a] border-2 ${currentTheme.border} ${currentTheme.glow} rounded-3xl text-white shadow-2xl overflow-hidden`}
            >
              {/* Subtle Glow */}
              <div className="absolute inset-0 rounded-3xl overflow-hidden pointer-events-none">
                <div
                  className="absolute -top-24 -left-24 w-60 h-60 rounded-full blur-3xl opacity-20"
                  style={{ backgroundColor: currentTheme.accent }}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 relative">
                {/* ========================================================= */}
                {/* LEFT / MAIN PASS SECTION (8 Columns on Desktop) */}
                {/* ========================================================= */}
                <div className="md:col-span-8 p-6 sm:p-7 flex flex-col justify-between space-y-5">
                  {/* Brand & Badge */}
                  <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
                    <div className="flex items-center gap-3">
                      <img
                        src="/logo.jpeg"
                        alt="VIBE Shillong"
                        className="w-10 h-10 object-contain mix-blend-screen shrink-0"
                      />
                      <div>
                        <h3 className="font-bold font-space text-base tracking-wider leading-none text-white">
                          VIBE SHILLONG
                        </h3>
                        <span className="text-[10px] text-white/50 tracking-widest uppercase mt-0.5 block font-mono">
                          Official Festival Pass · 2026
                        </span>
                      </div>
                    </div>

                    <span
                      className={`px-3 py-1 rounded-full text-[10px] sm:text-[11px] font-black tracking-wider uppercase shrink-0 whitespace-nowrap ${currentTheme.badge}`}
                    >
                      {fullPassTitle.toUpperCase()}
                    </span>
                  </div>

                  {/* Attendee Name */}
                  <div>
                    <span className="text-[10px] text-white/40 uppercase tracking-widest font-mono font-semibold block mb-0.5">
                      Attendee Name
                    </span>
                    <h2 className="font-extrabold font-space text-2xl sm:text-3xl text-white tracking-tight uppercase">
                      {activeTicket.customerName || 'Verified Guest'}
                    </h2>
                  </div>

                  {/* Date & Timing Specs */}
                  <div className="grid grid-cols-2 gap-2 py-3 px-4 rounded-2xl bg-white/[0.03] border border-white/10 text-center">
                    <div className="border-r border-white/10 pr-2">
                      <span className="text-[9px] uppercase tracking-wider text-white/40 block font-mono">Date</span>
                      <span className="font-bold font-space text-xs sm:text-sm text-white">12 DEC 2026</span>
                    </div>
                    <div className="pl-2">
                      <span className="text-[9px] uppercase tracking-wider text-white/40 block font-mono">Timing</span>
                      <span className={`font-bold font-space text-xs sm:text-sm ${currentTheme.text} truncate block`}>
                        {timingDisplay}
                      </span>
                    </div>
                  </div>

                  {/* Venue & Booking Meta */}
                  <div className="space-y-1.5 text-xs text-white/80">
                    <div className="flex items-center gap-2">
                      <MapPin size={14} className="text-neon-pink shrink-0" />
                      <span className="font-medium truncate">F Lounge by FTV, Shillong</span>
                    </div>
                    <div className="flex items-center gap-2 text-white/50 text-[11px]">
                      <TicketIcon size={13} className="text-neon-cyan shrink-0" />
                      <span>
                        Qty: {activeTicket.quantity || 1} Pass • ₹{Number(activeTicket.amountPaid || 0).toLocaleString('en-IN')} Paid • Non-Transferable
                      </span>
                    </div>
                  </div>

                  {/* Status Badge & Security Barcode */}
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-3">
                    {isCancelled ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 text-[11px] font-bold">
                        <ShieldCheck size={13} />
                        Status: CANCELLED / REFUNDED
                      </span>
                    ) : isUsed ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold">
                        <CheckCircle2 size={13} />
                        Status: USED (CHECKED-IN)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold">
                        <ShieldCheck size={13} />
                        Status: CONFIRMED & VALID
                      </span>
                    )}
                    <span className="font-mono text-xs text-white/30 tracking-[4px] uppercase select-none hidden sm:inline">
                      |||||||||||||||||||
                    </span>
                  </div>
                </div>

                {/* ========================================================= */}
                {/* RIGHT / STUB SECTION (4 Columns on Desktop, Clean Dashed Cut) */}
                {/* ========================================================= */}
                <div className="md:col-span-4 border-t-2 md:border-t-0 md:border-l-2 border-dashed border-white/20 bg-black/40 p-6 flex flex-col items-center justify-between text-center">
                  <div className="w-full">
                    <span className="text-[10px] font-mono tracking-widest text-white/40 uppercase block mb-3 font-semibold">
                      Digital Entry Stub
                    </span>

                    {/* QR Code Container */}
                    <div className="p-3 bg-white rounded-2xl shadow-xl inline-block mx-auto relative">
                      <QRCodeSVG
                        value={activeTicket.ticketId}
                        size={130}
                        level="H"
                        includeMargin={false}
                      />
                      <span className="text-[9px] font-mono font-bold mt-1.5 block tracking-wider uppercase text-black/80">
                        Scan for Gate Entry
                      </span>
                    </div>
                  </div>

                  {/* Ticket ID & Security Code */}
                  <div className="mt-4 w-full">
                    <span className="text-[9px] text-white/40 uppercase tracking-wider block font-mono">
                      Official Pass ID
                    </span>
                    <div className="flex items-center justify-center gap-1.5 mt-0.5">
                      <span className={`font-mono font-bold text-xs sm:text-sm ${currentTheme.text} tracking-wider`}>
                        {activeTicket.ticketId}
                      </span>
                      <button
                        type="button"
                        onClick={copyTicketId}
                        className="text-white/40 hover:text-white p-1 rounded transition-colors cursor-pointer"
                        title="Copy Pass ID"
                      >
                        {copiedId ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                      </button>
                    </div>
                    <div className={`mt-2 pt-2 border-t border-white/10 text-[10px] font-mono font-semibold flex items-center justify-center gap-1 ${isCancelled ? 'text-rose-400' : 'text-emerald-400'}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${isCancelled ? 'bg-rose-400' : 'bg-emerald-400 animate-pulse'}`} />
                      {isCancelled ? 'Pass Void / Cancelled' : isUsed ? 'Already Checked-In' : 'Active for Gate Entry'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Action Buttons */}
            <div className="w-full max-w-xl mx-auto flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
              {/* Primary Action: Download Official Ticket Pass */}
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className={`h-12 px-7 rounded-xl ${currentTheme.btn || 'bg-neon-pink text-[#080612] shadow-[0_0_25px_rgba(255,53,196,0.35)]'} font-black text-xs sm:text-sm uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2.5 active:scale-95 disabled:opacity-50`}
              >
                {downloading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Preparing Pass...</span>
                  </>
                ) : (
                  <>
                    <Download size={16} />
                    <span>Download Pass</span>
                  </>
                )}
              </button>

              {/* Secondary Navigation Actions */}
              <div className="grid grid-cols-2 sm:flex sm:items-center gap-3">
                <button
                  type="button"
                  onClick={onNavigateMyBookings}
                  className="h-12 px-5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 border border-white/15 hover:border-white/30 active:scale-95"
                >
                  <TicketIcon size={15} />
                  <span>View All Passes</span>
                </button>

                <button
                  type="button"
                  onClick={onNavigateHome}
                  className="h-12 px-5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 border border-white/15 hover:border-white/30 active:scale-95"
                >
                  <Home size={15} />
                  <span>Festival Home</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-8 text-center bg-white/[0.03] border border-white/10 rounded-3xl space-y-4">
            <p className="text-white/70 text-sm">No ticket pass found for this session.</p>
            <button
              onClick={onNavigateHome}
              className="px-6 py-2.5 rounded-xl bg-neon-pink text-black font-bold text-xs uppercase tracking-wider cursor-pointer"
            >
              Go to Festival Homepage
            </button>
          </div>
        )}

        {/* Helpful Event Details & Support Card */}
        <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
            <div className="flex items-center gap-2 text-neon-pink">
              <MapPin size={16} />
              <span className="font-bold text-xs uppercase tracking-wider">Venue Location</span>
            </div>
            <p className="text-xs text-white/80 font-medium">
              F Lounge by FTV, Shillong, Meghalaya
            </p>
            <p className="text-[11px] text-white/50">
              Please reach 15 minutes before your session time for smooth QR code gate check-in.
            </p>
            <a
              href="https://maps.google.com/?q=F+Lounge+by+FTV+Shillong"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-neon-cyan hover:underline pt-1"
            >
              <span>Get Google Maps Directions</span>
              <ExternalLink size={12} />
            </a>
          </div>

          <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
            <div className="flex items-center gap-2 text-emerald-400">
              <MessageCircle size={16} />
              <span className="font-bold text-xs uppercase tracking-wider">Help & On-Ground Support</span>
            </div>
            <p className="text-xs text-white/80 font-medium">
              Have questions or need to add more guests?
            </p>
            <p className="text-[11px] text-white/50">
              Our official festival support team is available on WhatsApp to assist you.
            </p>
            <a
              href="https://wa.me/918256985382"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-emerald-400 hover:underline pt-1"
            >
              <span>Chat on WhatsApp (+91 8256985382)</span>
              <ExternalLink size={12} />
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
