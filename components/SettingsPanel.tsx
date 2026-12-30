'use client'

import { useMemo, useRef, useState, useEffect } from 'react'
import gsap from 'gsap'
import { Order } from '@/lib/types'
import { annualReport, DATE_BASIS, DateBasis, PeriodKey, overallTotals, periodRange, tailoredByDay, unpaidOrders, workByTailor, yearsWithOrders } from '@/lib/tailorWork'
import DateCalendar from './DateCalendar'

type Theme = 'dark' | 'light'

interface Props {
  orders: Order[]
  theme: Theme
  onClose: () => void
  onOpenOrder?: (order: Order) => void
}

/** Which of the three reports the panel is showing */
type View = 'tailor' | 'unpaid' | 'all' | 'annual'

const VIEWS: { key: View; label: string; title: string }[] = [
  { key: 'tailor', label: 'By tailor',  title: 'Work by tailor' },
  { key: 'unpaid', label: 'Unpaid',     title: 'Unpaid' },
  { key: 'all',    label: 'Everything', title: 'Every order' },
  { key: 'annual', label: 'Annual',     title: 'The year' },
]

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'month',     label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
  { key: 'year',      label: 'This year' },
  { key: 'all',       label: 'All time' },
]

const money = (n: number) => '$' + n.toFixed(2)

/** One "label — count / amount" line */
function Line({ label, note, count, amount, light, strong = false }: {
  label: string; note?: string; count: number; amount: number; light: boolean; strong?: boolean
}) {
  return (
    <div className={`flex items-center gap-3 px-5 py-3.5 border-b last:border-0 ${light ? 'border-black/[0.06]' : 'border-white/[0.05]'}`}>
      <div className="flex-1 min-w-0">
        <p className={`text-sm ${strong ? 'font-semibold' : 'font-medium'} ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{label}</p>
        <p className={`text-[11px] mt-0.5 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
          {count} {count === 1 ? 'order' : 'orders'}{note ? ` · ${note}` : ''}
        </p>
      </div>
      <p className={`text-sm font-semibold shrink-0 tabular-nums ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{money(amount)}</p>
    </div>
  )
}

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

export default function SettingsPanel({ orders, theme, onClose, onOpenOrder }: Props) {
  const light = theme === 'light'
  const [view, setView] = useState<View>('tailor')
  const [year, setYear] = useState(() => new Date().getFullYear())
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
  // Unpaid and Everything go by drop-off, the one date every order has — otherwise
  // "from the beginning" would quietly drop everything older than the ready dates.
  const unpaid  = useMemo(() => unpaidOrders(orders, range.from, range.to), [orders, range])
  const overall = useMemo(() => overallTotals(orders, range.from, range.to), [orders, range])
  const annual  = useMemo(() => annualReport(orders, year), [orders, year])
  const years   = useMemo(() => yearsWithOrders(orders), [orders])

  // The two newer reports start on the whole history; work by tailor starts on this month
  function showView(next: View) {
    setView(next)
    setCustom(null)
    setPeriod(next === 'tailor' ? 'month' : 'all')
  }

  const countedBy = view === 'tailor' ? DATE_BASIS[basis].note : 'by drop-off date'
  const periodLabel = view === 'annual' ? String(year) : range.label

  const footer = view === 'tailor'
    ? { count: work.orders, amount: work.amount }
    : view === 'unpaid'
      ? { count: unpaid.owed.length + unpaid.waiting.length, amount: unpaid.owedAmount + unpaid.waitingAmount }
      : view === 'annual'
        ? { count: annual.orders, amount: annual.amount }
        : { count: overall.orders, amount: overall.amount }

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
            <p className={`text-base font-semibold ${light ? 'text-[#1C1A18]' : 'text-white'}`}>
              {VIEWS.find(v => v.key === view)!.title}
            </p>
            <p className={`text-[11px] mt-0.5 truncate ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>{periodLabel} · {countedBy}</p>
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
          <div role="radiogroup" aria-label="Report"
            className={`grid grid-cols-4 gap-1 rounded-xl p-1 mb-2 border ${light ? 'bg-[#FDFAF5] border-black/[0.08]' : 'bg-[#111] border-white/[0.06]'}`}>
            {VIEWS.map(v => (
              <button
                key={v.key}
                type="button"
                role="radio"
                aria-checked={view === v.key}
                onClick={() => showView(v.key)}
                className={`h-10 rounded-lg text-[11px] font-semibold transition-all ${
                  view === v.key
                    ? (light ? 'bg-[#1C1A18] text-[#F6F1E9]' : 'bg-white text-black')
                    : (light ? 'text-[#8A847C] hover:text-[#4A443C]' : 'text-[#A3A3A3] hover:text-white')
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>

          {view === 'tailor' && <div role="radiogroup" aria-label="Which date to count on"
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
          </div>}

          {view === 'annual' ? (
            <div className={`flex items-center gap-2 rounded-xl p-1 border ${light ? 'bg-[#FDFAF5] border-black/[0.08]' : 'bg-[#111] border-white/[0.06]'}`}>
              <button
                type="button"
                onClick={() => setYear(y => y - 1)}
                disabled={year <= (years[0] ?? year)}
                aria-label="The year before"
                className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors disabled:opacity-25 ${
                  light ? 'text-[#8A847C] hover:bg-black/[0.05]' : 'text-[#A3A3A3] hover:bg-white/[0.06]'
                }`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
              </button>
              <p className={`flex-1 text-center text-sm font-semibold tabular-nums ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{year}</p>
              <button
                type="button"
                onClick={() => setYear(y => y + 1)}
                disabled={year >= (years[years.length - 1] ?? year)}
                aria-label="The year after"
                className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors disabled:opacity-25 ${
                  light ? 'text-[#8A847C] hover:bg-black/[0.05]' : 'text-[#A3A3A3] hover:bg-white/[0.06]'
                }`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
              </button>
            </div>
          ) : (<>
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
                data-clear-range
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
          </>)}
        </div>

        {/* Each tailor */}
        {view === 'tailor' && <div className="flex-1 overflow-y-auto">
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
        </div>}

        {/* Unpaid: what is actually owed, kept apart from what simply has not been collected */}
        {view === 'unpaid' && <div className="flex-1 overflow-y-auto">
          {unpaid.owed.length === 0 && unpaid.waiting.length === 0 ? (
            <p className={`px-5 py-10 text-center text-sm ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
              Nothing unpaid in this period
            </p>
          ) : (
            <>
              <Line label="Owed" note="gone, never paid" count={unpaid.owed.length} amount={unpaid.owedAmount} light={light} strong />
              <Line label="Still here" note="pays at pickup" count={unpaid.waiting.length} amount={unpaid.waitingAmount} light={light} />

              {unpaid.owed.length > 0 && (
                <p className={`px-5 pt-4 pb-2 text-[11px] font-semibold uppercase tracking-wide ${light ? 'text-[#A89F94]' : 'text-[#777]'}`}>
                  Gone without paying
                </p>
              )}
              {unpaid.owed.map(o => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onOpenOrder?.(o)}
                  className={`w-full text-left flex items-center gap-3 px-5 py-3 border-b last:border-0 transition-colors ${
                    light ? 'border-black/[0.06] hover:bg-black/[0.03]' : 'border-white/[0.05] hover:bg-white/[0.03]'
                  }`}
                >
                  <span className={`text-[11px] font-mono font-semibold shrink-0 ${light ? 'text-[#8B7355]' : 'text-[#C4A882]'}`}>{o.id}</span>
                  <span className={`flex-1 min-w-0 text-sm truncate ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{o.customerName}</span>
                  <span className={`text-sm font-semibold shrink-0 tabular-nums ${light ? 'text-[#1C1A18]' : 'text-white'}`}>
                    {typeof o.totalAmount === 'number' ? money(o.totalAmount) : '—'}
                  </span>
                </button>
              ))}
            </>
          )}
        </div>}

        {/* The year, month by month */}
        {view === 'annual' && <div className="flex-1 overflow-y-auto">
          {annual.orders === 0 ? (
            <p className={`px-5 py-10 text-center text-sm ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
              Nothing taken in during {year}
            </p>
          ) : annual.months.map(m => (
            <div key={m.month}
              className={`relative flex items-center gap-3 px-5 py-3 border-b last:border-0 ${light ? 'border-black/[0.06]' : 'border-white/[0.05]'}`}>
              {/* How the month compares with the year's best, read at a glance */}
              <div className="absolute inset-y-0 left-0 pointer-events-none" style={{
                width: annual.busiest > 0 ? `${(m.amount / annual.busiest) * 100}%` : '0%',
                background: light ? 'rgba(139,115,85,0.10)' : 'rgba(196,168,130,0.10)',
              }} />
              <p className={`relative w-10 shrink-0 text-sm font-semibold ${
                m.orders === 0 ? (light ? 'text-[#C3BBAF]' : 'text-[#5A5A5A]') : (light ? 'text-[#1C1A18]' : 'text-white')
              }`}>{m.label}</p>
              <p className={`relative flex-1 text-[11px] ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
                {m.orders === 0 ? '—' : `${m.orders} ${m.orders === 1 ? 'order' : 'orders'}`}
              </p>
              <p className={`relative text-sm font-semibold shrink-0 tabular-nums ${
                m.orders === 0 ? (light ? 'text-[#C3BBAF]' : 'text-[#5A5A5A]') : (light ? 'text-[#1C1A18]' : 'text-white')
              }`}>{m.amount > 0 ? money(m.amount) : ''}</p>
            </div>
          ))}
        </div>}

        {/* Everything: the shop's own total, tailor or no tailor */}
        {view === 'all' && <div className="flex-1 overflow-y-auto">
          <Line label="Every order" count={overall.orders} amount={overall.amount} light={light} strong />
          <Line label="With a tailor on it" count={overall.withTailor} amount={overall.withTailorAmount} light={light} />
          <Line label="No tailor recorded" count={overall.withoutTailor} amount={overall.withoutTailorAmount} light={light} />
        </div>}

        {/* Totals and the small print */}
        <div className={`px-5 py-4 border-t ${light ? 'border-black/[0.08] bg-black/[0.02]' : 'border-white/[0.06] bg-white/[0.02]'}`}>
          <div className="flex items-center gap-3">
            <p className={`flex-1 text-sm font-semibold ${light ? 'text-[#1C1A18]' : 'text-white'}`}>
              Total
              <span className={`ml-2 text-[11px] font-normal ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
                {footer.count} {footer.count === 1 ? 'order' : 'orders'}
              </span>
            </p>
            <p className={`text-sm font-semibold tabular-nums ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{money(footer.amount)}</p>
          </div>
          <p className={`text-[11px] mt-2 leading-relaxed ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
            {view === 'tailor' && <>
              An order two tailors shared counts for both, with its money split between them.
              {work.noPrice > 0 && ` ${work.noPrice} ${work.noPrice === 1 ? 'order has' : 'orders have'} no price.`}
              {work.unassigned > 0 && ` ${work.unassigned} ${work.unassigned === 1 ? 'order has' : 'orders have'} no tailor set.`}
              {basis === 'ready' && work.noDate > 0 && ` ${work.noDate} tailored ${work.noDate === 1 ? 'order was' : 'orders were'} never marked ready, so ${work.noDate === 1 ? 'it is' : 'they are'} left out.`}
            </>}
            {view === 'unpaid' && <>
              Only &quot;Owed&quot; is money missing: the rest are still in the shop and get paid at pickup.
              {unpaid.noPrice > 0 && ` ${unpaid.noPrice} of them ${unpaid.noPrice === 1 ? 'has' : 'have'} no price.`}
              {' '}Orders older than 2026 all read unpaid because the shop was not recording payment then.
            </>}
            {view === 'annual' && <>
              Every order taken in during {year}, by drop-off date.
              {annual.noPrice > 0 && ` ${annual.noPrice} ${annual.noPrice === 1 ? 'order has' : 'orders have'} no price.`}
              {years.length > 0 && years[0] === year && ' This is as far back as the records go.'}
            </>}
            {view === 'all' && <>
              Every order taken in, whether or not a tailor was ever put on it.
              {overall.noPrice > 0 && ` ${overall.noPrice} ${overall.noPrice === 1 ? 'order has' : 'orders have'} no price, so ${overall.noPrice === 1 ? 'it adds' : 'they add'} nothing to the total.`}
            </>}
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
