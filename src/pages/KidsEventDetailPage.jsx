import { useState, useEffect, useRef } from 'react'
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
import { kidsActivities } from '../data/eventData'
import VideoShowcase from '../components/VideoShowcase'

const kidsHeroImages = [
  { src: '/images/tina/kids-hero.avif', alt: 'Kids Neon Carnival Main Stage & Games' },
  { src: '/images/tina/Neon Family Glow Party.avif', alt: 'Kids Neon Carnival Family Glow Party' },
  { src: '/images/tina/Neon Cat Face Painting Fun.avif', alt: 'Kids Cosmetic Face Painting' },
  { src: '/images/tina/Neon Glowstick Dance Party.avif', alt: 'Glow Stick Dance Party' },
  { src: '/images/tina/Neon Butterfly Blacklight Crafting.avif', alt: 'DIY Blacklight Crafting Workshop' },
  { src: '/images/tina/Neon Ring Toss Party.avif', alt: 'Neon Carnival Soft Play & Games' },
]

export default function KidsEventDetailPage({ packages = [], onOpenBooking, onNavigateHome }) {
  const [currentSlide, setCurrentSlide] = useState(0)
  const touchStartX = useRef(null)

  const kidsPkg = (packages || []).find((p) => p.key === 'kids')
  const kidsPrice = kidsPkg ? Number(kidsPkg.price) : null

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const nextSlide = () => setCurrentSlide((prev) => (prev + 1) % kidsHeroImages.length)
  const prevSlide = () => setCurrentSlide((prev) => (prev - 1 + kidsHeroImages.length) % kidsHeroImages.length)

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
    <div className="w-full font-dm text-[#f8f5ff] selection:bg-neon-cyan selection:text-black">
      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-8 pb-20 sm:pb-14 space-y-8">
        {/* ========================================================= */}
        {/* HERO CAROUSEL: Clickable Card Anywhere + Book Pass Button Only */}
        {/* ========================================================= */}
        <section
          onClick={() => onOpenBooking('kids')}
          className="group relative w-full aspect-[2/1] rounded-2xl sm:rounded-3xl overflow-hidden border border-white/10 bg-[#07040e] cursor-pointer shadow-2xl"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {/* Images with clean fade transition */}
          {kidsHeroImages.map((img, idx) => {
            const isActive = idx === currentSlide
            return (
              <div
                key={idx}
                className={`absolute inset-0 transition-opacity duration-700 ease-out ${isActive ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'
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
                  onOpenBooking('kids')
                }}
                className="h-8 xs:h-9 sm:h-12 px-3.5 xs:px-4 sm:px-7 rounded-lg sm:rounded-xl bg-neon-cyan hover:bg-neon-cyan/90 text-[#071016] font-space font-extrabold text-[10px] xs:text-[11px] sm:text-sm uppercase tracking-wider transition-all cursor-pointer inline-flex items-center justify-center active:scale-95 shadow-[0_0_20px_rgba(53,234,255,0.4)] border border-neon-cyan/40"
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
            <span className="px-2.5 py-1 rounded bg-neon-cyan/15 text-neon-cyan font-bold uppercase">
              Family Day Pass
            </span>
            <span className="text-white/60">Saturday, 12 December 2026</span>
            <span className="text-white/30">•</span>
            <span className="text-white/60">12:00 PM – 7:30 PM</span>
            <span className="text-white/30">•</span>
            <span className="text-white/60">F Lounge by FTV, Shillong</span>
          </div>

          <h1 className="font-bold font-space text-3xl sm:text-5xl text-white tracking-tight">
            KIDS <span className="gradient-text">NEON CARNIVAL</span><span className="text-neon-cyan">.</span>
          </h1>

          <p className="text-white/70 text-sm sm:text-base max-w-3xl leading-relaxed">
            A safe, supervised ultraviolet glowing carnival for children and families. Features skin-safe neon face painting, interactive soft play games, DIY blacklight crafting workshops, and guided glow dance sessions.
          </p>
        </div>

        {/* Quick Booking CTA Bar (Right Below Title & Overview) */}
        <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-neon-cyan/15 via-[#0d1422] to-transparent border border-neon-cyan/30 shadow-[0_0_25px_rgba(53,234,255,0.12)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-2.5 h-2.5 rounded-full bg-neon-cyan animate-ping shrink-0" />
            <div>
              <div className="text-xs font-mono font-bold text-neon-cyan uppercase tracking-wider">
                Family Day Pass • Limited Entry Slots
              </div>
              <div className="text-lg sm:text-xl font-bold font-space text-white">
                {kidsPrice !== null ? `₹${kidsPrice.toLocaleString('en-IN')}` : '...'} <span className="text-xs font-normal text-white/60">(Admit 2: 1 Child + 1 Parent)</span>
              </div>
            </div>
          </div>
          <button
            onClick={() => onOpenBooking('kids')}
            className="w-full sm:w-auto px-7 py-3 rounded-xl bg-neon-cyan hover:bg-neon-cyan/90 text-[#071016] font-space font-extrabold text-xs sm:text-sm uppercase tracking-wider transition-all cursor-pointer shadow-[0_0_20px_rgba(53,234,255,0.35)] active:scale-95 text-center shrink-0"
          >
            Book Family Pass
          </button>
        </div>

        {/* 4 Clean Activity Cards (No extra icons, flat, full-bleed images) */}
        <div id="kids-activities" className="space-y-4">
          <h2 className="font-bold font-space text-xl text-white">
            Activities & Experiences
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {kidsActivities.map((item) => (
              <div
                key={item.title}
                className="group relative h-64 rounded-xl overflow-hidden border border-white/10 bg-[#0d071a]"
              >
                <img
                  src={item.img}
                  alt={item.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#07040e]/95 via-[#07040e]/40 to-transparent flex flex-col justify-end p-4">
                  <h3 className="text-sm font-bold text-white">{item.title}</h3>
                  <p className="text-xs text-white/60 mt-1 line-clamp-2">{item.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Mid-Page Fun Guarantee Banner */}
        <div className="p-6 rounded-2xl bg-gradient-to-r from-[#0d1828] to-[#07040e] border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="text-center sm:text-left">
            <h3 className="font-bold font-space text-lg text-white">All 4 Activities & Workshops Included in Pass</h3>
            <p className="text-xs text-white/60 mt-1">Free skin-safe neon face painting, DIY blacklight crafts, games, and glow dance party with 1 pass.</p>
          </div>
          <button
            onClick={() => onOpenBooking('kids')}
            className="w-full sm:w-auto px-7 py-3 rounded-xl bg-neon-cyan text-[#071016] font-space font-extrabold text-xs uppercase tracking-wider hover:opacity-90 active:scale-95 transition-all shadow-[0_0_20px_rgba(53,234,255,0.3)] cursor-pointer shrink-0"
          >
            Reserve Kids Spot
          </button>
        </div>

        {/* Essential Rules / Guidelines (Simple Flat Row, No Icon Spam) */}
        <div className="p-6 rounded-xl bg-white/[0.02] border border-white/10 space-y-3">
          <h3 className="font-bold font-space text-base text-white">Important Parent Guidelines</h3>
          <ul className="text-xs text-white/70 space-y-2 list-disc list-inside">
            <li>Strictly family-friendly and zero-alcohol event environment.</li>
            <li>All cosmetic glow face paints are 100% non-toxic, hypoallergenic, and water-soluble.</li>
            <li>Matching security tags issued to child and accompanying parent upon entry.</li>
            <li>Dedicated parent seating and refreshment lounge available throughout the event.</li>
          </ul>
        </div>

        {/* Clean Booking Action Banner (Flat, No Heavy Shadow) */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 p-6 sm:p-7 rounded-xl bg-[#0d1422] border border-neon-cyan/30">
          <div>
            <span className="text-[11px] font-mono font-bold text-neon-cyan uppercase">
              Family Pass • Admit 2 (1 Child + 1 Parent)
            </span>
            <h3 className="font-bold font-space text-2xl text-white mt-1">
              Kids Neon Carnival Pass
            </h3>
            <p className="text-xs text-white/60 mt-0.5">
              Includes full carnival entry, face painting, DIY craft materials, and dance party.
            </p>
          </div>

          <div className="flex items-center gap-4 w-full sm:w-auto justify-between sm:justify-end shrink-0">
            <div className="font-bold font-space text-3xl text-white">{kidsPrice !== null ? `₹${kidsPrice.toLocaleString('en-IN')}` : '...'}</div>
            <button
              onClick={() => onOpenBooking('kids')}
              className="inline-flex items-center justify-center px-7 py-3 text-xs font-bold bg-neon-cyan text-[#071016] hover:opacity-90 transition-all rounded-lg cursor-pointer"
            >
              BOOK PASSES
            </button>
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
          <span className="text-[10px] uppercase font-mono tracking-wider text-white/60 block">Family Pass (Admit 2)</span>
          <span className="text-xl font-bold font-space text-white">{kidsPrice !== null ? `₹${kidsPrice.toLocaleString('en-IN')}` : '...'}</span>
        </div>
        <button
          onClick={() => onOpenBooking('kids')}
          className="inline-flex items-center justify-center px-6 py-2.5 rounded-lg bg-neon-cyan text-[#071016] text-xs font-bold hover:opacity-90 active:scale-95 transition-all shadow-[0_0_15px_rgba(53,234,255,0.3)] cursor-pointer"
        >
          Book Pass
        </button>
      </aside>
    </div>
  )
}
