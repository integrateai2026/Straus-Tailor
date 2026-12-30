'use client'

import { useMemo, useRef, useState, useEffect } from 'react'
import gsap from 'gsap'
import { Order } from '@/lib/types'
import { DATE_BASIS, DateBasis, PeriodKey, periodRange, tailoredByDay, workByTailor } from '@/lib/tailorWork'
import DateCalendar from './DateCalendar'

type Theme = 'dark' | 'light'

interface Props {
  orders: Order[]
  theme: Theme
  onClose: () => void
}

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'month',     label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
  { key: 'year',      label: 'This year' },
  { key: 'all',       label: 'All time' },
]

const money = (n: number) => '$' + n.toFixed(2)

const dayName = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** "Dec 1 – Dec 15, 2026", keeping both years when they differ */
function rangeName(from: string, to: string): string {
  if (from === to) return dayName(from)
  const sameYear = from.slice(0, 4) === to.slice(0, 4)
  const start = sameYear
    ? new Date(from + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : dayName(from)
  return start + ' – ' + dayName(to)
}

export default function SettingsPanel({ orders, theme, onClose }: Props) {
  const light = theme === 'light'
  const [period, setPeriod] = useState<PeriodKey>('month')
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null) // a range picked by hand
  const [picking, setPicking] = useState<'from' | 'to' | null>(null)
  const [pendingFrom, setPendingFrom] = useState('')
  const [basis, setBasis] = useState<DateBasis>('ready')   // ready = the day the work was finished

  // The figures are the owner's business, so the gear asks for a PIN every time.
  // The PIN itself is only ever checked on the server.
  const [unlocked, setUnlocked] = useState(false)
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState('')
  const [checking, setChecking] = useState(false)

  async function submitPin() {
    if (pin.length < 4 || checking) return
    setChecking(true)
    setPinError('')
    try {
      const res = await fetch('/api/admin/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      })
      if (res.ok) { setUnlocked(true); setPin('') }
      else {
        const body = await res.json().catch(() => ({}))
        setPinError(body.error ?? 'Wrong PIN')
        setPin('')
      }
    } catch {
      setPinError('No connection')
      setPin('')
    } finally {
      setChecking(false)
    }
  }
  const backdropRef = useRef<HTMLDivElement>(null)
  const panelRef    = useRef<HTMLDivElement>(null)

  useEffect(() => {
    gsap.fromTo(backdropRef.current, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: 'power2.out' })
    gsap.fromTo(panelRef.current, { y: -12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.3, ease: 'power3.out' })
  }, [])

  function close() {
    const tl = gsap.timeline({ onComplete: onClose })
    tl.to(panelRef.current, { y: -8, opacity: 0, duration: 0.15, ease: 'power2.in' })
    tl.to(backdropRef.current, { opacity: 0, duration: 0.12 }, '-=0.05')
  }

  const range = useMemo(
    () => custom ? { ...custom, label: rangeName(custom.from, custom.to) } : periodRange(period),
    [custom, period],
  )
  const work = useMemo(() => workByTailor(orders, range.from, range.to, basis), [orders, range, basis])

  // Numbers under the days in the calendar, counted the same way as the report
  const dayCounts = useMemo(() => tailoredByDay(orders, basis), [orders, basis])

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-sm p-4 pt-[8vh]"
      style={{ opacity: 0 }}
      onClick={(e) => { if (e.target === backdropRef.current) close() }}
    >
      <div
        ref={panelRef}
        className="w-full max-w-md max-h-[80vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden"
        style={{ opacity: 0, ...(light
          ? { background: '#F6F1E9', borderColor: 'rgba(0,0,0,0.10)' }
          : { background: '#141414', borderColor: '#2a2a2a' }) }}
      >
        {/* Header */}
        <div className={`flex items-center justify-between px-5 py-4 border-b ${light ? 'border-black/[0.08]' : 'border-white/[0.06]'}`}>
          <div className="min-w-0">
            <p className={`text-base font-semibold ${light ? 'text-[#1C1A18]' : 'text-white'}`}>Work by tailor</p>
            <p className={`text-[11px] mt-0.5 truncate ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>{range.label} · {DATE_BASIS[basis].note}</p>
          </div>
          <button
            onClick={close}
            aria-label="Close"
            className={`w-10 h-10 -mr-2 shrink-0 rounded-full flex items-center justify-center transition-colors ${light ? 'text-[#A89F94] hover:text-[#1C1A18]' : 'text-[#999] hover:text-white'}`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {!unlocked ? (
          <div className="px-5 py-6 flex flex-col items-center">
            <p className={`text-[11px] mb-4 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
              {pinError || 'Enter the admin PIN'}
            </p>

            {/* What has been typed, as dots */}
            <div className="flex gap-2.5 h-4 mb-6" aria-label={`${pin.length} digits entered`}>
              {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
                <span key={i} className="w-2.5 h-2.5 rounded-full transition-colors" style={{
                  background: i < pin.length
                    ? (light ? '#1C1A18' : '#fff')
                    : (light ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.16)'),
                }} />
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2 w-full max-w-[260px]">
              {['1','2','3','4','5','6','7','8','9'].map(d => (
                <button key={d} type="button"
                  onClick={() => { setPinError(''); setPin(p => (p.length < 12 ? p + d : p)) }}
                  className={`h-14 rounded-xl border text-lg font-semibold transition-colors ${
                    light ? 'bg-[#FDFAF5] border-black/[0.08] text-[#1C1A18] active:bg-black/[0.06]'
                          : 'bg-[#111] border-white/[0.06] text-white active:bg-white/[0.08]'
                  }`}>{d}</button>
              ))}
              <button type="button"
                onClick={() => { setPinError(''); setPin(p => p.slice(0, -1)) }}
                aria-label="Delete the last digit"
                className={`h-14 rounded-xl border flex items-center justify-center transition-colors ${
                  light ? 'border-black/[0.08] text-[#8A847C] active:bg-black/[0.06]'
                        : 'border-white/[0.06] text-[#999] active:bg-white/[0.08]'
                }`}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><line x1="18" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="18" y2="15"/>
                </svg>
              </button>
              <button type="button"
                onClick={() => { setPinError(''); setPin(p => (p.length < 12 ? p + '0' : p)) }}
                className={`h-14 rounded-xl border text-lg font-semibold transition-colors ${
                  light ? 'bg-[#FDFAF5] border-black/[0.08] text-[#1C1A18] active:bg-black/[0.06]'
                        : 'bg-[#111] border-white/[0.06] text-white active:bg-white/[0.08]'
                }`}>0</button>
              <button type="button"
                onClick={submitPin}
                disabled={pin.length < 4 || checking}
                className={`h-14 rounded-xl text-sm font-semibold transition-all disabled:opacity-35 ${
                  light ? 'bg-[#1C1A18] text-[#F6F1E9]' : 'bg-white text-black'
                }`}>
                {checking ? '…' : 'OK'}
              </button>
            </div>
          </div>
        ) : (
        <>
        {/* Period */}
        <div className={`px-5 py-3 border-b ${light ? 'border-black/[0.08]' : 'border-white/[0.06]'}`}>
          <div role="radiogroup" aria-label="Which date to count on"
            className={`grid grid-cols-2 gap-1 rounded-xl p-1 mb-2 border ${light ? 'bg-[#FDFAF5] border-black/[0.08]' : 'bg-[#111] border-white/[0.06]'}`}>
            {(['ready', 'dropoff'] as DateBasis[]).map(b => (
              <button
                key={b}
                type="button"
                role="radio"
                aria-checked={basis === b}
                onClick={() => setBasis(b)}
                className={`h-10 rounded-lg text-[11px] font-semibold transition-all ${
                  basis === b
                    ? (light ? 'bg-[#1C1A18] text-[#F6F1E9]' : 'bg-white text-black')
                    : (light ? 'text-[#8A847C] hover:text-[#4A443C]' : 'text-[#A3A3A3] hover:text-white')
                }`}
              >
                {DATE_BASIS[b].label}
              </button>
            ))}
          </div>

          <div role="radiogroup" aria-label="Period"
            className={`grid grid-cols-4 gap-1 rounded-xl p-1 border ${light ? 'bg-[#FDFAF5] border-black/[0.08]' : 'bg-[#111] border-white/[0.06]'}`}>
            {PERIODS.map(p => (
              <button
                key={p.key}
                type="button"
                role="radio"
                aria-checked={!custom && period === p.key}
                onClick={() => { setCustom(null); setPeriod(p.key) }}
                className={`h-10 rounded-lg text-[11px] font-semibold transition-all ${
                  !custom && period === p.key
                    ? (light ? 'bg-[#1C1A18] text-[#F6F1E9]' : 'bg-white text-black')
                    : (light ? 'text-[#8A847C] hover:text-[#4A443C]' : 'text-[#A3A3A3] hover:text-white')
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Any two dates */}
          <div className="flex gap-2 mt-2">
            <button
              onClick={() => { setPendingFrom(''); setPicking('from') }}
              className={`flex-1 h-10 px-3 rounded-xl border text-[11px] font-semibold transition-all ${
                custom
                  ? (light ? 'bg-[#1C1A18] text-[#F6F1E9] border-[#1C1A18]' : 'bg-white text-black border-white')
                  : (light ? 'bg-[#FDFAF5] text-[#6B6358] border-black/[0.10] hover:border-black/[0.25]'
                           : 'bg-[#111] text-[#A3A3A3] border-white/[0.08] hover:border-white/[0.20]')
              }`}
            >
              {custom ? rangeName(custom.from, custom.to) : 'Pick any two dates'}
            </button>
            {custom && (
              <button
                onClick={() => setCustom(null)}
                aria-label="Back to the set periods"
                className={`w-10 h-10 shrink-0 rounded-xl border flex items-center justify-center transition-colors ${
                  light ? 'border-black/[0.10] text-[#A89F94] hover:text-[#1C1A18]' : 'border-white/[0.08] text-[#999] hover:text-white'
                }`}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Each tailor */}
        <div className="flex-1 overflow-y-auto">
          {work.rows.length === 0 ? (
            <p className={`px-5 py-10 text-center text-sm ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
              No tailored orders in this period
            </p>
          ) : work.rows.map(r => (
            <div key={r.name}
              className={`flex items-center gap-3 px-5 py-3.5 border-b last:border-0 ${light ? 'border-black/[0.06]' : 'border-white/[0.05]'}`}>
              <div className="flex-1 min-w-0">
                <p className={`text-sm font-semibold truncate ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{r.name}</p>
                <p className={`text-[11px] mt-0.5 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
                  {r.orders} {r.orders === 1 ? 'order' : 'orders'}
                  {r.noPrice > 0 && ` · ${r.noPrice} with no price`}
                </p>
              </div>
              <p className={`text-sm font-semibold shrink-0 tabular-nums ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{money(r.amount)}</p>
            </div>
          ))}
        </div>

        {/* Totals and the small print */}
        <div className={`px-5 py-4 border-t ${light ? 'border-black/[0.08] bg-black/[0.02]' : 'border-white/[0.06] bg-white/[0.02]'}`}>
          <div className="flex items-center gap-3">
            <p className={`flex-1 text-sm font-semibold ${light ? 'text-[#1C1A18]' : 'text-white'}`}>
              Total
              <span className={`ml-2 text-[11px] font-normal ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
                {work.orders} {work.orders === 1 ? 'order' : 'orders'}
              </span>
            </p>
            <p className={`text-sm font-semibold tabular-nums ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{money(work.amount)}</p>
          </div>
          <p className={`text-[11px] mt-2 leading-relaxed ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
            An order two tailors shared counts for both, with its money split between them.
            {work.noPrice > 0 && ` ${work.noPrice} ${work.noPrice === 1 ? 'order has' : 'orders have'} no price.`}
            {work.unassigned > 0 && ` ${work.unassigned} ${work.unassigned === 1 ? 'order has' : 'orders have'} no tailor set.`}
            {basis === 'ready' && work.noDate > 0 && ` ${work.noDate} tailored ${work.noDate === 1 ? 'order was' : 'orders were'} never marked ready, so ${work.noDate === 1 ? 'it is' : 'they are'} left out.`}
          </p>
        </div>
        </>
        )}
      </div>

      {unlocked && picking && (
        <DateCalendar
          key={picking}
          value={picking === 'from' ? (custom?.from ?? '') : (pendingFrom || custom?.to || '')}
          title={picking === 'from' ? 'From' : 'To'}
          counts={dayCounts}
          countUnit={{ one: 'with a tailor', other: 'with a tailor' }}
          allowPast
          palette={light ? 'paper' : 'dark'}
          onSelect={day => {
            if (picking === 'from') { setPendingFrom(day); setPicking('to'); return }
            // Picked backwards? Take the two days as the range either way.
            const from = pendingFrom && day < pendingFrom ? day : pendingFrom
            const to   = pendingFrom && day < pendingFrom ? pendingFrom : day
            setCustom({ from, to })
            setPicking(null)
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  )
}
