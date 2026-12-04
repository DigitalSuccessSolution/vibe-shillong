import { useEffect, useState, useRef } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Calendar,
  Clock,
  MapPin,
} from 'lucide-react'
import { adultHighlights } from '../data/eventData'
import VideoShowcase from '../components/VideoShowcase'

const adultHeroImages = [
  { src: '/images/tina/adult-hero.avif', alt: 'Adult Neon Nights Club Rave & Stage' },
  { src: '/images/tina/Neon Nightclub Dancefloor Spectacle.avif', alt: 'Adult Neon Nights Club Rave' },
  { src: '/images/tina/UV Neon Dance Floor Celebration.avif', alt: 'High Energy UV Dance Floor' },
  { src: '/images/tina/Neon Runway Fashion Show.avif', alt: 'Blacklight Neon Runway Fashion Show' },
  { src: '/images/tina/Neon Photo Booth Celebration.avif', alt: 'Neon Glow Photo Booth & Crowd' },
]

export default function AdultEventDetailPage({ packages = [], onOpenBooking, onNavigateHome }) {
  const [currentSlide, setCurrentSlide] = useState(0)
  const touchStartX = useRef(null)

  const adultPkg = (packages || []).find((p) => p.key === 'adult')
  const vipPkg = (packages || []).find((p) => p.key === 'vip')
  const adultPrice = adultPkg ? Number(adultPkg.price) : null
  const vipPrice = vipPkg ? Number(vipPkg.price) : null

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const nextSlide = () => setCurrentSlide((prev) => (prev + 1) % adultHeroImages.length)
  const prevSlide = () => setCurrentSlide((prev) => (prev - 1 + adultHeroImages.length) % adultHeroImages.length)

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX
  }

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null) return
    const touchEndX = e.changedTouches[0].clientX
    const diff = touchStartX.current - touchEndX
    if (diff > 50) nextSlide()
    if (diff < -50) prevSlide()
    touchStartX.current = null
  }

  return (
    <div className="w-full font-dm text-[#f8f5ff] selection:bg-neon-pink selection:text-black">
      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-8 pb-20 sm:pb-14 space-y-8">
        {/* ========================================================= */}
        {/* HERO CAROUSEL: Clickable Card Anywhere + Book Pass Button Only */}
        {/* ========================================================= */}
        <section
          onClick={() => onOpenBooking('adult')}
          className="group relative w-full aspect-[2/1] rounded-2xl sm:rounded-3xl overflow-hidden border border-white/10 bg-[#07040e] cursor-pointer shadow-2xl"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {/* Images with clean fade transition */}
          {adultHeroImages.map((img, idx) => {
            const isActive = idx === currentSlide
            return (
              <div
                key={idx}
                className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                  isActive ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'
                }`}
              >
                <img
                  src={img.src}
                  alt={img.alt}
                  className="w-full h-full object-cover object-center group-hover:scale-[1.02] transition-transform duration-500"
                />
              </div>
            )
          })}

          {/* Carousel Arrow Controls (Always Visible on Mobile & Desktop) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              prevSlide()
            }}
            aria-label="Previous slide"
            className="flex absolute left-1.5 sm:left-4 top-1/2 -translate-y-1/2 z-20 w-7 h-7 sm:w-10 sm:h-10 rounded-full bg-black/60 hover:bg-black/90 active:scale-90 text-white backdrop-blur-sm border border-white/20 items-center justify-center transition-all cursor-pointer shadow-lg"
          >
            <ChevronLeft size={14} className="sm:hidden" />
            <ChevronLeft size={18} className="hidden sm:block" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              nextSlide()
            }}
            aria-label="Next slide"
            className="flex absolute right-1.5 sm:right-4 top-1/2 -translate-y-1/2 z-20 w-7 h-7 sm:w-10 sm:h-10 rounded-full bg-black/60 hover:bg-black/90 active:scale-90 text-white backdrop-blur-sm border border-white/20 items-center justify-center transition-all cursor-pointer shadow-lg"
          >
            <ChevronRight size={14} className="sm:hidden" />
            <ChevronRight size={18} className="hidden sm:block" />
          </button>

          {/* Bottom Bar: Clean Sleek Booking CTA (Shown on photo slides where there is no pre-rendered graphic button) */}
          {currentSlide > 0 && (
            <div className="absolute bottom-2.5 sm:bottom-6 left-3 sm:left-8 z-20 flex items-center">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenBooking('adult')
                }}
                className="h-8 xs:h-9 sm:h-12 px-3.5 xs:px-4 sm:px-7 rounded-lg sm:rounded-xl bg-neon-pink hover:bg-neon-pink/90 text-[#080612] font-space font-extrabold text-[10px] xs:text-[11px] sm:text-sm uppercase tracking-wider transition-all cursor-pointer inline-flex items-center justify-center active:scale-95 shadow-[0_0_20px_rgba(255,53,196,0.4)] border border-neon-pink/40"
              >
                Book Pass Now
              </button>
            </div>
          )}
        </section>

        {/* ========================================================= */}
        {/* MAIN TITLE & OVERVIEW CONTENT (POSITIONED NEATLY BELOW HERO) */}
        {/* ========================================================= */}
        <div className="space-y-4 pt-2">
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
            <span className="px-2.5 py-1 rounded bg-neon-pink/15 text-neon-pink font-bold uppercase">
              Strictly 18+
            </span>
            <span className="text-white/60">Saturday, 12 December 2026</span>
            <span className="text-white/30">•</span>
            <span className="text-white/60">8:00 PM Onwards</span>
            <span className="text-white/30">•</span>
            <span className="text-white/60">F Lounge by FTV, Shillong</span>
          </div>

          <h1 className="font-bold font-space text-3xl sm:text-5xl text-white tracking-tight">
            ADULT <span className="gradient-text">NEON NIGHTS</span><span className="text-neon-pink">.</span>
          </h1>

          <p className="text-white/70 text-sm sm:text-base max-w-3xl leading-relaxed">
            Shillong’s premier ultraviolet nightlife party featuring high-energy bass, UV laser rigging, blacklight fashion competition, and celebrity headliner <strong>DJ Tina</strong> performing live.
          </p>
        </div>

        {/* Quick Booking CTA Bar (Right Below Title & Overview) */}
        <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-neon-pink/15 via-[#140b22] to-transparent border border-neon-pink/30 shadow-[0_0_25px_rgba(255,53,196,0.12)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-2.5 h-2.5 rounded-full bg-neon-pink animate-ping shrink-0" />
            <div>
              <div className="text-xs font-mono font-bold text-neon-pink uppercase tracking-wider">
                Limited Passes Available • Instant E-Pass
              </div>
              <div className="text-lg sm:text-xl font-bold font-space text-white">
                Adult Nightclub Entry: {adultPrice !== null ? `₹${adultPrice.toLocaleString('en-IN')}` : '...'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <button
              onClick={() => onOpenBooking('adult')}
              className="flex-1 sm:flex-none px-6 py-3 rounded-xl bg-neon-pink hover:bg-neon-pink/90 text-[#080612] font-space font-extrabold text-xs sm:text-sm uppercase tracking-wider transition-all cursor-pointer shadow-[0_0_20px_rgba(255,53,196,0.35)] active:scale-95 text-center"
            >
              Book Pass Now
            </button>
            <button
              onClick={() => onOpenBooking('vip')}
              className="px-5 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-neon-lime border border-neon-lime/30 font-space font-bold text-xs uppercase tracking-wider transition-all cursor-pointer text-center"
            >
              VIP Table
            </button>
          </div>
        </div>

        {/* Headliner Spotlight: DJ Tina (Single Headliner Portrait) */}
        <div id="adult-lineup" className="p-6 sm:p-8 rounded-xl bg-white/[0.02] border border-white/10">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            {/* Single Photo Left */}
            <div className="md:col-span-4">
              <div className="relative aspect-[4/5] rounded-xl overflow-hidden border border-white/10 bg-black group shadow-xl">
                <img
                  src="/images/tina/tina.avif"
                  alt="DJ Tina - Celebrity Headliner"
                  className="w-full h-full object-cover object-top brightness-95 group-hover:scale-105 transition-transform duration-500"
                  loading="lazy"
                />
                <div className="absolute inset-x-0 bottom-0 p-3.5 bg-gradient-to-t from-black/85 via-black/40 to-transparent flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-neon-pink animate-ping" />
                    <span className="text-xs font-mono text-neon-pink font-bold uppercase tracking-wider">
                      Celebrity Headliner
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Bio Right */}
            <div className="md:col-span-8 space-y-3">
              <span className="text-xs font-mono font-bold text-neon-pink uppercase">
                Main Stage Headliner
              </span>
              <h2 className="font-bold font-space text-2xl sm:text-3xl text-white">
                DJ Tina Live Performance
              </h2>
              <p className="text-xs sm:text-sm text-white/70 leading-relaxed">
                Known across India’s major music circuits, DJ Tina headlines the night with a curated two-hour set of commercial EDM, Bollywood remixes, and electro-house synchronized with ultraviolet lasers and confetti drops.
              </p>
              <div className="flex flex-wrap gap-4 text-xs font-mono text-white/60 pt-2">
                <span>Set: 11:30 PM – 1:30 AM</span>
                <span>•</span>
                <span>Genre: Commercial EDM & Bollywood</span>
                <span>•</span>
                <span>Production: Lasers & Confetti</span>
              </div>
              <div className="pt-2">
                <button
                  onClick={() => onOpenBooking('adult')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-neon-pink/20 hover:bg-neon-pink text-neon-pink hover:text-[#080612] border border-neon-pink/40 text-xs font-bold font-space uppercase tracking-wider transition-all cursor-pointer"
                >
                  Book Pass for DJ Tina Live
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* 6 Clean Highlight Cards (No extra icons, flat, full-bleed images) */}
        <div className="space-y-4">
          <h2 className="font-bold font-space text-xl text-white">
            Nightclub Highlights
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {adultHighlights.map((h) => (
              <div
                key={h.label}
                className="group relative h-60 rounded-xl overflow-hidden border border-white/10 bg-[#0d071a]"
              >
                <img
                  src={h.img}
                  alt={h.label}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#07040e]/95 via-[#07040e]/40 to-transparent flex items-end p-4">
                  <h3 className="text-sm font-bold text-white">{h.label}</h3>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Mid-Page Festival Hype Banner */}
        <div className="p-6 rounded-2xl bg-gradient-to-r from-[#180824] to-[#07040e] border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="text-center sm:text-left">
            <h3 className="font-bold font-space text-lg text-white">Ready for Shillong's Biggest Ultraviolet Night?</h3>
            <p className="text-xs text-white/60 mt-1">Live DJ Sets • UV Blacklight Lasers • Glow Face Paint • Signature Drinks</p>
          </div>
          <button
            onClick={() => onOpenBooking('adult')}
            className="w-full sm:w-auto px-7 py-3 rounded-xl bg-neon-pink text-[#080612] font-space font-extrabold text-xs uppercase tracking-wider hover:opacity-90 active:scale-95 transition-all shadow-[0_0_20px_rgba(255,53,196,0.3)] cursor-pointer shrink-0"
          >
            Get Tickets Now
          </button>
        </div>

        {/* Essential Guidelines (Simple Flat Row, No Icon Spam) */}
        <div className="p-6 rounded-xl bg-white/[0.02] border border-white/10 space-y-3">
          <h3 className="font-bold font-space text-base text-white">Event Guidelines & Dress Code</h3>
          <ul className="text-xs text-white/70 space-y-2 list-disc list-inside">
            <li>Strictly 18+ event. Physical government photo ID (Aadhaar/Passport/Driving License) mandatory at the gate.</li>
            <li>Dress Code: White, fluorescent neon green, or electric pink outfits glow best under UV blacklights.</li>
            <li>Complimentary neon paint styling booths available inside the club.</li>
            <li>Standard club rules apply. Management reserves the right of admission.</li>
          </ul>
        </div>

        {/* Clean Pass Options Banner (Flat, No Heavy Shadow) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* General Pass */}
          <div className="p-6 rounded-xl bg-[#140b22] border border-neon-pink/30 flex flex-col justify-between space-y-4">
            <div>
              <span className="text-[11px] font-mono font-bold text-neon-pink uppercase">
                Standard Entry
              </span>
              <h3 className="font-bold font-space text-xl text-white mt-1">Adult Entry Pass</h3>
              <p className="text-xs text-white/60 mt-0.5">
                Includes main stage access, DJ Tina live set, 1 welcome drink, and glow bands.
              </p>
            </div>
            <div className="flex items-center justify-between pt-2">
              <span className="text-2xl font-bold font-space text-white">{adultPrice !== null ? `₹${adultPrice.toLocaleString('en-IN')}` : '...'}</span>
              <button
                onClick={() => onOpenBooking('adult')}
                className="px-6 py-2.5 rounded-lg bg-neon-pink text-[#080612] text-xs font-bold hover:opacity-90 transition-all cursor-pointer"
              >
                Book Pass
              </button>
            </div>
          </div>

          {/* VIP Pass */}
          <div className="p-6 rounded-xl bg-[#10170a] border border-neon-lime/30 flex flex-col justify-between space-y-4">
            <div>
              <span className="text-[11px] font-mono font-bold text-neon-lime uppercase">
                VIP Access
              </span>
              <h3 className="font-bold font-space text-xl text-white mt-1">VIP Table & Bottle Service</h3>
              <p className="text-xs text-white/60 mt-0.5">
                Reserved elevated table, dedicated butler & bottle service, and express zero-queue entry.
              </p>
            </div>
            <div className="flex items-center justify-between pt-2">
              <span className="text-2xl font-bold font-space text-white">{vipPrice !== null ? `₹${vipPrice.toLocaleString('en-IN')}` : '...'}</span>
              <button
                onClick={() => onOpenBooking('vip')}
                className="px-6 py-2.5 rounded-lg bg-neon-lime text-[#080612] text-xs font-bold hover:opacity-90 transition-all cursor-pointer"
              >
                Reserve Table
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Festival Party Reels Showcase */}
      <div className="w-full">
        <VideoShowcase />
      </div>

      {/* Mobile Sticky Booking Bar */}
      <aside aria-label="Mobile booking action" className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#07040e]/95 backdrop-blur-xl border-t border-white/10 px-5 py-3 flex items-center justify-between shadow-[0_-8px_30px_rgba(0,0,0,0.8)]">
        <div>
          <span className="text-[10px] uppercase font-mono tracking-wider text-white/60 block">Passes from</span>
          <span className="text-xl font-bold font-space text-white">{adultPrice !== null ? `₹${adultPrice.toLocaleString('en-IN')}` : '...'}</span>
        </div>
        <button
          onClick={() => onOpenBooking('adult')}
          className="inline-flex items-center justify-center px-6 py-2.5 rounded-lg bg-neon-pink text-[#080612] text-xs font-bold hover:opacity-90 active:scale-95 transition-all shadow-[0_0_15px_rgba(255,53,196,0.3)] cursor-pointer"
        >
          Book Pass
        </button>
      </aside>
    </div>
  )
}
