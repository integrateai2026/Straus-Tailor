'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { Order, OrderChanges, OrderStatus, SmsThread } from '@/lib/types'
import { applyOrderChanges } from '@/lib/orderSync'
import { phoneDigits } from '@/lib/phone'
import { lastCounterActivity } from '@/lib/orderHistory'
import { countsByDay, dayActivity, DayActivity, localDay, timeOfDay, todayISO } from '@/lib/dayActivity'
import OrderDetail from './OrderDetail'
import { useMessages } from './MessagesProvider'
import MessagesPanel from './MessagesPanel'
import MessageToasts from './MessageToasts'
import ConversationSheet from './ConversationSheet'
import OrderDatePicker, { DATE_MODES, DateMode, DateModeSwitch, orderDate } from './OrderDatePicker'
import DateCalendar from './DateCalendar'
import DayActivityBar, { DayShow } from './DayActivityBar'
import SettingsPanel from './SettingsPanel'

type Tab = 'all' | OrderStatus
export type Theme = 'dark' | 'light'

const TABS: { key: Tab; label: string }[] = [
  { key: 'all',       label: 'All' },
  { key: 'active',    label: 'Active' },
  { key: 'notified',  label: 'Ready' },
  { key: 'completed', label: 'Completed' },
]

// Job status config — "notified" displays as "Ready"
const STATUS_CONFIG: Record<Theme, Record<string, { label: string; badge: string }>> = {
  dark: {
    active:    { label: 'Active',     badge: 'bg-amber-500/12 text-amber-300 border border-amber-500/25' },
    notified:  { label: 'Ready',      badge: 'bg-sky-500/12 text-sky-300 border border-sky-500/25' },
    completed: { label: 'Completed',  badge: 'bg-white/[0.06] text-[#888] border border-white/[0.09]' },
  },
  light: {
    active:    { label: 'Active',     badge: 'bg-amber-500/15 text-amber-800 border border-amber-600/30' },
    notified:  { label: 'Ready',      badge: 'bg-sky-500/12 text-sky-700 border border-sky-600/30' },
    completed: { label: 'Completed',  badge: 'bg-black/[0.05] text-[#6B6358] border border-black/[0.10]' },
  },
}

function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10)
    return `(${digits.slice(0,3)}) ${digits.slice(3,6)}-${digits.slice(6)}`
  if (digits.length === 11 && digits[0] === '1')
    return `+1 (${digits.slice(1,4)}) ${digits.slice(4,7)}-${digits.slice(7)}`
  return raw
}

function getDueInfo(iso: string, theme: Theme): { top: string; bottom: string; color: string; bg: string; ring: string; overdue: boolean } {
  const light = theme === 'light'
  if (!iso) return { top: '—', bottom: '', color: light ? 'text-[#8A847C]' : 'text-[#8A8A8A]', bg: light ? 'bg-black/[0.05]' : 'bg-[#1a1a1a]', ring: '', overdue: false }
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const due = new Date(iso + 'T00:00:00')
  const diff = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))

  if (diff < 0)   return light
    ? { top: `${Math.abs(diff)}d`, bottom: 'late',  color: 'text-red-700',      bg: 'bg-red-600/12',    ring: 'ring-1 ring-red-600/30', overdue: true  }
    : { top: `${Math.abs(diff)}d`, bottom: 'late',  color: 'text-red-400',      bg: 'bg-red-500/12',    ring: 'ring-1 ring-red-500/30', overdue: true  }
  if (diff === 0) return light
    ? { top: 'Today',              bottom: 'due',   color: 'text-amber-800',    bg: 'bg-amber-500/15',  ring: 'ring-1 ring-amber-600/30', overdue: false }
    : { top: 'Today',              bottom: 'due',   color: 'text-amber-300',    bg: 'bg-amber-500/12',  ring: 'ring-1 ring-amber-500/25', overdue: false }
  if (diff === 1) return light
    ? { top: '1d',                 bottom: 'left',  color: 'text-amber-800',    bg: 'bg-amber-500/15',  ring: 'ring-1 ring-amber-600/25', overdue: false }
    : { top: '1d',                 bottom: 'left',  color: 'text-amber-300',    bg: 'bg-amber-500/12',  ring: 'ring-1 ring-amber-500/20', overdue: false }
  if (diff <= 3)  return light
    ? { top: `${diff}d`,           bottom: 'left',  color: 'text-amber-800/70', bg: 'bg-amber-500/10',  ring: '', overdue: false }
    : { top: `${diff}d`,           bottom: 'left',  color: 'text-amber-300/70', bg: 'bg-amber-500/8',   ring: '', overdue: false }
  if (diff <= 7)  return light
    ? { top: `${diff}d`,           bottom: 'left',  color: 'text-[#6B6358]',    bg: 'bg-black/[0.05]',  ring: '', overdue: false }
    : { top: `${diff}d`,           bottom: 'left',  color: 'text-[#A3A3A3]',       bg: 'bg-[#1e1e1e]',    ring: '', overdue: false }
  return light
    ? { top: `${diff}d`,           bottom: 'left',  color: 'text-[#8A847C]',    bg: 'bg-black/[0.04]',  ring: '', overdue: false }
    : { top: `${diff}d`,           bottom: 'left',  color: 'text-[#8A8A8A]',       bg: 'bg-[#181818]',    ring: '', overdue: false }
}

// Picked-up orders show when they were picked up instead of a due countdown (never "late")
function getPickupInfo(pickedUpAt: string | undefined, today: string): { top: string; bottom: string } {
  const day = localDay(pickedUpAt)
  if (!day) return { top: 'Done', bottom: '' }
  return {
    top: day === today ? 'Today' : new Date(day + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    bottom: 'picked up',
  }
}

interface Props { onCustomerForm?: () => void }

export default function StaffDashboard({ onCustomerForm }: Props) {
  const [tab, setTab]         = useState<Tab>('all')
  const [allOrders, setAllOrders] = useState<Order[]>([])
  const [search, setSearch]   = useState('')
  const [selected, setSelected] = useState<Order | null>(null)
  const [loading, setLoading] = useState(true)
  const [reminderState, setReminderState] = useState<'idle' | 'sending' | 'sent' | 'error' | 'none'>('idle')
  const [reminderMsg, setReminderMsg] = useState('')
  const [theme, setTheme] = useState<Theme>('dark')
  const [showMessages, setShowMessages] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [conversation, setConversation] = useState<SmsThread | null>(null) // texts from a number with no orders
  const [focusMessages, setFocusMessages] = useState(false)                // open the order scrolled to its texts
  const [dateFilter, setDateFilter] = useState<{ mode: DateMode; date: string } | null>(null) // one day's orders
  const [dateMode, setDateMode] = useState<DateMode>('due')                // last Due / Drop-off choice
  const [pickingDate, setPickingDate] = useState(false)
  const [activityDay, setActivityDay] = useState<string | null>(null)   // Today view: 'today' (follows the clock) or a YYYY-MM-DD
  const [activityShow, setActivityShow] = useState<DayShow>('all')       // both, or just the drop-offs / pickups
  const [pickingActivityDay, setPickingActivityDay] = useState(false)
  const [today, setToday] = useState(todayISO)
  const { threads, unread } = useMessages()

  // Unread customer texts per order, for the badges on order rows
  const unreadByOrder = useMemo(() => {
    const counts = new Map<string, number>()
    for (const t of threads) {
      if (t.orderId && t.unread > 0) counts.set(t.orderId, (counts.get(t.orderId) ?? 0) + t.unread)
    }
    return counts
  }, [threads])
  // Other orders from the same customer that are still in the shop, for the "+N" row badge.
  // Matched on the phone number, since names repeat. Picked-up orders have left, so they don't count.
  const stillHereByPhone = useMemo(() => {
    const byPhone = new Map<string, Order[]>()
    for (const o of allOrders) {
      if (o.pickedUp || o.status === 'completed') continue
      const key = phoneDigits(o.phone)
      if (key.length < 10) continue   // a blank or partial number would lump strangers together
      const list = byPhone.get(key)
      if (list) list.push(o)
      else byPhone.set(key, [o])
    }
    // Oldest drop-off first, so the badge's note leads with the one that has waited longest
    for (const list of byPhone.values()) list.sort((a, b) => (a.dropoffDate ?? '').localeCompare(b.dropoffDate ?? ''))
    return byPhone
  }, [allOrders])

  // Cap how many rows are in the DOM at once — search still covers ALL orders,
  // this only limits what's painted. Keeps tab switching fast forever.
  const PAGE_SIZE = 100
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  useEffect(() => { setVisibleCount(PAGE_SIZE) }, [tab, search, dateFilter, activityDay, activityShow])

  // The store iPad stays open for days: keep "today" current so the Today view rolls over at midnight
  useEffect(() => {
    const tick = () => setToday(todayISO())
    const timer = setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])

  // Load saved theme (per-device)
  useEffect(() => {
    if (localStorage.getItem('straus_staff_theme') === 'light') setTheme('light')
  }, [])

  function toggleTheme() {
    setTheme(t => {
      const next = t === 'dark' ? 'light' : 'dark'
      localStorage.setItem('straus_staff_theme', next)
      return next
    })
  }

  const light = theme === 'light'

  async function sendReminders() {
    setReminderState('sending')
    try {
      const res = await fetch('/api/staff/send-reminders')
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed')
      if (data.sent === 0) {
        setReminderState('none')
        setReminderMsg('No orders due today or tomorrow')
      } else {
        setReminderState('sent')
        setReminderMsg(`Sent for ${data.sent} order${data.sent > 1 ? 's' : ''}`)
      }
    } catch {
      setReminderState('error')
      setReminderMsg('Failed to send')
    }
    setTimeout(() => { setReminderState('idle'); setReminderMsg('') }, 4000)
  }

  const headerRef = useRef<HTMLDivElement>(null)
  const tabsRef   = useRef<HTMLDivElement>(null)
  const listRef   = useRef<HTMLDivElement>(null)
  const cursorRef      = useRef<string | null>(null) // where the last refresh left off; null = load everything
  const lastFullRef    = useRef(0)       // when every order was last loaded
  const ordersRef      = useRef<Order[]>([]) // the current list, to merge changes into
  const animateRowsRef = useRef(true)    // only animate rows on real navigation, never on background refreshes
  const fetchSeqRef    = useRef(0)       // ignore out-of-order responses from overlapping fetches

  useEffect(() => { ordersRef.current = allOrders }, [allOrders])

  // Load every order once, then only what changed; tabs and search filter instantly on-device.
  // Safety nets: everything reloads every 30 minutes, on Refresh, and whenever this device's
  // order count doesn't match the server's.
  const fetchOrders = useCallback(async (reloadAll = false) => {
    // Skip background polls while hidden — but never block the FIRST load,
    // some webviews misreport visibility and would strand the spinner
    if (document.hidden && cursorRef.current) return
    const everything = reloadAll || !cursorRef.current || Date.now() - lastFullRef.current > 30 * 60_000
    const seq = ++fetchSeqRef.current
    try {
      const res = await fetch(`/api/orders?since=${everything ? '' : encodeURIComponent(cursorRef.current ?? '')}`)
      if (seq !== fetchSeqRef.current) return // superseded by a newer fetch
      if (res.status === 401) { window.location.reload(); return } // session expired — back to login
      if (!res.ok) return
      const data: OrderChanges = await res.json()
      if (seq !== fetchSeqRef.current) return
      if (!data || !Array.isArray(data.orders) || typeof data.cursor !== 'string') return
      // Same array back when nothing really changed — no redraw
      const next = applyOrderChanges(ordersRef.current, data)
      if (next !== ordersRef.current) {
        ordersRef.current = next
        setAllOrders(next)
      }
      if (data.full) lastFullRef.current = Date.now()
      // Out of step with the server (e.g. an order removed by hand): reload everything next time
      cursorRef.current = next.length === data.total ? data.cursor : null
      setLoading(false) // only clear the spinner once real data has arrived
    } catch {
      // network hiccup or malformed response — keep showing current data; next poll retries
    }
  }, [])

  useEffect(() => {
    fetchOrders()
    const interval = setInterval(() => fetchOrders(), 15000)
    const onVisible = () => { if (!document.hidden) fetchOrders() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fetchOrders])

  // Client-side filter + sort — instant tab switching and search, no network round-trip
  const tabAndSearch = useMemo(() => {
    const digitsOf = (s: string) => s.replace(/\D/g, '')
    let list = tab === 'all' ? allOrders : allOrders.filter(o => o.status === tab)
    const q = search.trim().toLowerCase()
    if (q) {
      const qDigits = digitsOf(q)
      list = list.filter(o =>
        o.customerName.toLowerCase().includes(q) ||
        o.id.toLowerCase().includes(q) ||
        o.phone.toLowerCase().includes(q) ||
        (qDigits.length > 0 && digitsOf(o.phone).includes(qDigits))
      )
    }
    return list
  }, [allOrders, tab, search])

  // Today view: everything dropped off and picked up on the shown day. The counts are the
  // day's totals on every tab; the list below still follows the tab and search.
  const shownDay = activityDay === 'today' ? today : activityDay
  const dayActivities = useMemo(() => {
    if (!shownDay) return null
    const found = new Map<string, DayActivity>()
    for (const o of allOrders) {
      const a = dayActivity(o, shownDay)
      if (a) found.set(o.id, a)
    }
    return found
  }, [allOrders, shownDay])

  const dayCounts = useMemo(() => {
    const counts = { dropoffs: 0, pickups: 0 }
    for (const a of dayActivities?.values() ?? []) {
      if (a.dropoff) counts.dropoffs++
      if (a.pickup) counts.pickups++
    }
    return counts
  }, [dayActivities])

  // The Today view's calendar: drop-offs + pickups under each day, split for the picked day
  const activityCalendar = useMemo(() => {
    if (!pickingActivityDay) return null
    const byDay = countsByDay(allOrders)
    const totals = Object.fromEntries(Object.entries(byDay).map(([day, c]) => [day, c.dropoffs + c.pickups]))
    return { byDay, totals }
  }, [pickingActivityDay, allOrders])

  // …then the Today view or the picked day (by due date or drop-off date), then sort
  const orders = useMemo(() => {
    if (dayActivities) {
      // Latest drop-off or pickup first; a tapped number narrows it to that kind
      const at = (o: Order) => dayActivities.get(o.id)?.at ?? 0
      return tabAndSearch
        .filter(o => {
          const a = dayActivities.get(o.id)
          return !!a && (activityShow === 'all' || (activityShow === 'dropoffs' ? a.dropoff : a.pickup))
        })
        .sort((a, b) => at(b) - at(a))
    }
    const list = dateFilter
      ? tabAndSearch.filter(o => orderDate(o, dateFilter.mode) === dateFilter.date)
      : tabAndSearch
    if (tab === 'all') {
      // Latest drop-offs and pickups first (each order's time worked out once, not per comparison)
      return list
        .map(o => ({ o, at: lastCounterActivity(o) }))
        .sort((a, b) => b.at - a.at)
        .map(({ o }) => o)
    }
    return [...list].sort((a, b) => {
      // Other tabs: soonest due / most overdue first
      if (!a.dueDate && !b.dueDate) return 0
      if (!a.dueDate) return 1
      if (!b.dueDate) return -1
      return a.dueDate.localeCompare(b.dueDate)
    })
  }, [tabAndSearch, dateFilter, tab, dayActivities, activityShow])

  useEffect(() => {
    const tl = gsap.timeline()
    if (headerRef.current) tl.fromTo(headerRef.current, { y: -16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out' })
    if (tabsRef.current)   tl.fromTo(tabsRef.current,   { y: -8,  opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, ease: 'power2.out' }, '-=0.2')
  }, [])

  // Row entry animation — runs before paint (no flash) and only when flagged by navigation.
  // Only the first screenful animates; rows below the fold render instantly.
  useLayoutEffect(() => {
    if (loading || !listRef.current || !animateRowsRef.current) return
    animateRowsRef.current = false
    const rows = Array.from(listRef.current.querySelectorAll('.order-row')).slice(0, 15)
    if (rows.length) gsap.fromTo(rows,
      { y: 10, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.3, stagger: 0.04, ease: 'power2.out' }
    )
  }, [orders, loading, tab, selected])

  // Instant tab switching — every tap commits immediately; the staggered
  // row entry provides the transition polish. No tween chain = no dropped taps.
  function switchTab(t: Tab) {
    if (t === tab) return
    animateRowsRef.current = true
    setTab(t)
    if (selected) setSelected(null)
  }

  // Calendar: one day's orders. Lands on the tab that shows exactly what the calendar
  // counted — Due: not ready yet (Active); Drop-off: everything dropped off (All).
  function showDate(mode: DateMode, date: string) {
    animateRowsRef.current = true
    setTab(DATE_MODES[mode].tab)
    setSearch('')
    setActivityDay(null)
    setDateMode(mode)
    setDateFilter({ mode, date })
  }

  // Today button: everything dropped off or picked up today, across all orders
  function openToday() {
    animateRowsRef.current = true
    setTab('all')
    setSearch('')
    setDateFilter(null)
    setActivityShow('all')
    setToday(todayISO())
    setActivityDay('today')
  }

  function showActivityDay(day: string) {
    animateRowsRef.current = true
    setActivityDay(day === today ? 'today' : day)
  }

  function closeActivity() {
    animateRowsRef.current = true
    setActivityDay(null)
    setActivityShow('all')
  }

  // Open a conversation from the Messages panel or a new-text alert: on its order,
  // or in a standalone sheet when the number has no orders
  async function openThread(t: SmsThread) {
    setConversation(null)
    let order = t.orderId ? allOrders.find(o => o.id === t.orderId) : undefined
    if (!order && t.orderId) {
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(t.orderId)}`)
        if (res.ok) order = await res.json()
      } catch {
        // fall back to the standalone conversation below
      }
    }
    if (order) {
      setFocusMessages(true)
      setSelected(order)
    } else {
      setConversation(t)
    }
  }

  // Header button colors per theme (inline styles for the reminder button states)
  const btnIdle = light
    ? { color: '#6B6358', borderColor: 'rgba(0,0,0,0.12)', background: 'transparent' }
    : { color: '#9CA3AF', borderColor: 'rgba(255,255,255,0.08)', background: 'transparent' }
  const btnMuted = light
    ? { color: '#8A847C', borderColor: 'rgba(0,0,0,0.12)', background: 'transparent' }
    : { color: '#888',    borderColor: 'rgba(255,255,255,0.08)', background: 'transparent' }
  const btnSent = light
    ? { color: '#15803d', borderColor: 'rgba(21,128,61,0.30)',  background: 'rgba(21,128,61,0.08)' }
    : { color: '#4ade80', borderColor: 'rgba(74,222,128,0.25)', background: 'rgba(74,222,128,0.08)' }
  const btnError = light
    ? { color: '#b91c1c', borderColor: 'rgba(185,28,28,0.30)',  background: 'rgba(185,28,28,0.08)' }
    : { color: '#f87171', borderColor: 'rgba(248,113,113,0.25)', background: 'rgba(248,113,113,0.08)' }

  return (
    <div className={`min-h-screen flex flex-col ${light ? 'bg-[#F1EBE1]' : 'bg-[#0a0a0a]'}`}>
      {/* Header */}
      <div ref={headerRef} className={`px-6 pt-7 pb-4 border-b ${light ? 'border-black/[0.08]' : 'border-white/[0.06]'}`} style={{ opacity: 0 }}>
        {/* Wraps onto two lines on phones instead of pushing the page wider than the screen */}
        <div className="flex flex-wrap items-center justify-between gap-3 max-w-3xl mx-auto">
          <div>
            <p className={`text-sm font-semibold tracking-wide ${light ? 'text-[#1C1A18]' : 'text-white'}`}>Staff Dashboard</p>
            <p className={`text-[11px] mt-0.5 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>Straus Tailor Shop</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Theme toggle */}
            <button
              onClick={toggleTheme}
              title={light ? 'Switch to dark mode' : 'Switch to light mode'}
              className="flex items-center justify-center w-10 h-10 rounded-xl border transition-all"
              style={btnIdle}
            >
              {light ? (
                /* moon — switch back to dark */
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
                </svg>
              ) : (
                /* sun — switch to light */
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="5"/>
                  <line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
                  <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
                </svg>
              )}
            </button>

            {/* Settings — how much work each tailor has done */}
            <button
              onClick={() => setShowSettings(true)}
              title="Work by tailor"
              aria-label="Settings"
              className="flex items-center justify-center w-10 h-10 rounded-xl border transition-all"
              style={btnIdle}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3"/>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
              </svg>
            </button>

            {/* Messages — customer texts, with unread count */}
            <button
              onClick={() => setShowMessages(true)}
              title="Texts from customers"
              aria-label={unread > 0 ? `Messages, ${unread} unread` : 'Messages'}
              className="relative flex items-center gap-2 px-3.5 h-10 rounded-xl text-xs font-medium transition-all border"
              style={unread > 0
                ? (light
                    ? { color: '#0369a1', borderColor: 'rgba(2,132,199,0.35)', background: 'rgba(14,165,233,0.10)' }
                    : { color: '#7dd3fc', borderColor: 'rgba(56,189,248,0.30)', background: 'rgba(56,189,248,0.10)' })
                : btnIdle}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
              </svg>
              <span className="hidden sm:inline">Messages</span>
              {unread > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-sky-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </button>

            {/* Send Reminders button */}
            <button
              onClick={sendReminders}
              disabled={reminderState === 'sending'}
              title="Send SMS reminders for orders due today or tomorrow"
              className="flex items-center gap-2 px-3.5 h-10 rounded-xl text-xs font-medium transition-all border"
              style={
                reminderState === 'sent'    ? btnSent :
                reminderState === 'error'   ? btnError :
                reminderState === 'none'    ? btnMuted :
                reminderState === 'sending' ? btnMuted :
                                              btnIdle
              }
            >
              {reminderState === 'sending' ? (
                <svg className="animate-spin" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
              ) : reminderState === 'sent' ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              ) : reminderState === 'error' ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              ) : (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
              )}
              {reminderState === 'sending' ? 'Sending…' :
               reminderState === 'sent'    ? reminderMsg :
               reminderState === 'error'   ? reminderMsg :
               reminderState === 'none'    ? reminderMsg :
               'Reminders'}
            </button>

            <button onClick={onCustomerForm}
              className={`flex items-center gap-2 px-4 h-10 rounded-xl text-xs font-medium transition-all border ${
                light
                  ? 'text-[#6B6358] hover:text-[#1C1A18] border-black/[0.12] hover:border-black/[0.25] hover:bg-black/[0.04]'
                  : 'text-[#9CA3AF] hover:text-white border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.04]'
              }`}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
              </svg>
              Customer Form
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 flex flex-col max-w-3xl mx-auto w-full">
        {/* Tabs */}
        <div ref={tabsRef} className="px-6 pt-4 pb-3" style={{ opacity: 0 }}>
          <div className={`flex gap-1 border rounded-xl p-1 ${light ? 'bg-[#FDFAF5] border-black/[0.08]' : 'bg-[#111] border-white/[0.06]'}`}>
            {TABS.map(({ key, label }) => (
              <button key={key} onClick={() => switchTab(key)}
                className={`flex-1 h-11 rounded-lg text-xs font-semibold transition-all ${
                  tab === key
                    ? (light ? 'bg-[#1C1A18] text-[#F6F1E9]' : 'bg-white text-black')
                    : (light ? 'text-[#8A847C] hover:text-[#4A443C]' : 'text-[#999] hover:text-white')
                }`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {selected ? (
          <div className="flex-1 overflow-hidden">
            <OrderDetail
              key={selected.id}
              order={selected}
              theme={theme}
              focusMessages={focusMessages}
              alsoHere={(stillHereByPhone.get(phoneDigits(selected.phone)) ?? []).filter(o => o.id !== selected.id)}
              onOpenOrder={(o) => { setFocusMessages(false); setSelected(o) }}
              onBack={() => { animateRowsRef.current = true; setSelected(null); setFocusMessages(false); fetchOrders() }}
              onUpdate={(u) => { setAllOrders(p => p.map(o => o.id === u.id ? u : o)); setSelected(u) }}
            />
          </div>
        ) : (
          <div className="flex-1 flex flex-col px-6 pb-6">
            {/* Search + pick a day */}
            <div className="flex gap-2 mb-3">
              <div className={`flex-1 min-w-0 flex items-center gap-3 border rounded-xl px-4 h-11 ${light ? 'bg-[#FDFAF5] border-black/[0.10]' : 'bg-[#111] border-white/[0.06]'}`}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={light ? '#8A847C' : '#8A8A8A'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                <input value={search} onChange={e => setSearch(e.target.value)}
                  placeholder="Search by name, phone, or order ID…"
                  className={`flex-1 min-w-0 bg-transparent text-sm outline-none ${light ? 'text-[#1C1A18] placeholder-[#A89F94]' : 'text-white placeholder-[#8A8A8A]'}`}/>
                {search && (
                  <button onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className={`w-11 h-11 -mr-4 shrink-0 flex items-center justify-center transition-colors ${light ? 'text-[#A89F94] hover:text-[#6B6358]' : 'text-[#8A8A8A] hover:text-white'}`}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                  </button>
                )}
              </div>
              <button
                onClick={openToday}
                title="Today's drop-offs and pickups"
                className={`shrink-0 h-11 px-4 rounded-xl border text-xs font-semibold transition-colors ${
                  activityDay
                    ? (light ? 'bg-[#8B7355]/[0.12] border-[#8B7355]/45 text-[#6B5A43]' : 'bg-[#C4A882]/[0.12] border-[#C4A882]/40 text-[#C4A882]')
                    : (light ? 'bg-[#FDFAF5] border-black/[0.10] text-[#6B6358] hover:text-[#1C1A18]' : 'bg-[#111] border-white/[0.06] text-[#9CA3AF] hover:text-white')
                }`}
              >
                Today
              </button>
              <button
                onClick={() => setPickingDate(true)}
                aria-label="Show one day's orders"
                title="Show one day's orders"
                className={`shrink-0 w-11 h-11 rounded-xl border flex items-center justify-center transition-colors ${
                  dateFilter
                    ? (light ? 'bg-[#8B7355]/[0.12] border-[#8B7355]/45 text-[#6B5A43]' : 'bg-[#C4A882]/[0.12] border-[#C4A882]/40 text-[#C4A882]')
                    : (light ? 'bg-[#FDFAF5] border-black/[0.10] text-[#8A847C] hover:text-[#4A443C]' : 'bg-[#111] border-white/[0.06] text-[#999] hover:text-white')
                }`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
              </button>
            </div>

            {/* Today view: the day's drop-off and pickup counts */}
            {shownDay && (
              <DayActivityBar
                day={shownDay}
                today={today}
                counts={dayCounts}
                show={activityShow}
                theme={theme}
                onShow={s => { animateRowsRef.current = true; setActivityShow(s) }}
                onDay={showActivityDay}
                onPickDay={() => setPickingActivityDay(true)}
                onClose={closeActivity}
              />
            )}

            {/* The picked day: flip Due / Drop-off, change the day, or × back to all dates */}
            {!shownDay && dateFilter && (
              <div className="flex items-center gap-2 mb-3 flex-wrap">
                <DateModeSwitch
                  mode={dateFilter.mode}
                  theme={theme}
                  onChange={m => showDate(m, dateFilter.date)}
                />
                {/* The day and its × stay together; the year is left off on phone-width screens */}
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setPickingDate(true)}
                    className={`h-12 px-4 rounded-xl border text-sm font-semibold transition-colors ${
                      light ? 'bg-[#FDFAF5] border-black/[0.10] text-[#1C1A18] hover:border-black/[0.22]' : 'bg-[#111] border-white/[0.08] text-white hover:border-white/[0.16]'
                    }`}
                  >
                    {new Date(dateFilter.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                    <span className="hidden sm:inline">, {dateFilter.date.slice(0, 4)}</span>
                  </button>
                  <button
                    onClick={() => setDateFilter(null)}
                    aria-label="Show all dates"
                    title="Show all dates"
                    className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${light ? 'text-[#8A847C] hover:bg-black/[0.05] hover:text-[#1C1A18]' : 'text-[#A3A3A3] hover:bg-white/[0.05] hover:text-white'}`}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                  </button>
                </div>
              </div>
            )}

            {/* Meta row */}
            <div className="flex items-center justify-between mb-2.5">
              <p className={`text-[11px] ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
                {orders.length} {orders.length === 1 ? 'order' : 'orders'}
              </p>
              <button onClick={() => fetchOrders(true)}
                className={`text-[11px] py-2.5 px-2.5 -my-2.5 -mx-2.5 transition-colors flex items-center gap-1.5 ${light ? 'text-[#A89F94] hover:text-[#4A443C]' : 'text-[#8A8A8A] hover:text-white'}`}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="23 4 23 10 17 10"/>
                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
                </svg>
                Refresh
              </button>
            </div>

            {/* Order list */}
            <div ref={listRef} className="flex-1 space-y-2">
              {loading ? (
                <div className="flex items-center justify-center py-16">
                  <svg className={`animate-spin ${light ? 'text-[#C9C2B6]' : 'text-[#999]'}`} width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                  </svg>
                </div>
              ) : orders.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <p className={`text-sm ${light ? 'text-[#8A847C]' : 'text-[#A3A3A3]'}`}>No orders found</p>
                  <p className={`text-xs mt-1 ${light ? 'text-[#A89F94]' : 'text-[#8A8A8A]'}`}>
                    {shownDay
                      ? `No ${activityShow === 'dropoffs' ? 'drop-offs' : activityShow === 'pickups' ? 'pickups' : 'drop-offs or pickups'} on ${new Date(shownDay + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}${search || tab !== 'all' ? ' here' : ''}`
                      : dateFilter
                      ? `Nothing ${DATE_MODES[dateFilter.mode].verb} on ${new Date(dateFilter.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}${search || tab !== DATE_MODES[dateFilter.mode].tab ? ' here' : ''}`
                      : search ? 'Try a different search' : 'Orders will appear here'}
                  </p>
                </div>
              ) : orders.slice(0, visibleCount).map((order) => {
                // Completed orders are done: the box shows when they were picked up, never "late"
                const due = order.status === 'completed'
                  ? { ...getPickupInfo(order.pickedUpAt, today), overdue: false, color: light ? 'text-[#8A847C]' : 'text-[#8A8A8A]', bg: light ? 'bg-black/[0.04]' : 'bg-[#181818]', ring: '' }
                  : getDueInfo(order.dueDate, theme)
                const unreadTexts = unreadByOrder.get(order.id) ?? 0
                const alsoHere = (stillHereByPhone.get(phoneDigits(order.phone)) ?? []).filter(o => o.id !== order.id)
                const activity = dayActivities?.get(order.id) // Today view only
                return (
                  <button
                    key={order.id}
                    onClick={() => { setFocusMessages(unreadTexts > 0); setSelected(order) }}
                    className={`order-row w-full text-left rounded-2xl px-4 py-3.5 transition-all group border ${
                      due.overdue
                        ? (light
                            ? 'bg-red-600/[0.06] border-red-600/[0.22] hover:bg-red-600/[0.09]'
                            : 'bg-red-500/[0.05] border-red-500/[0.18] hover:bg-red-500/[0.08]')
                        : (light
                            ? 'bg-[#FDFAF5] border-black/[0.08] hover:border-black/[0.16] hover:bg-[#FFFDF9]'
                            : 'bg-[#111] border-white/[0.06] hover:border-white/[0.12] hover:bg-[#151515]')
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      {/* Urgency badge */}
                      <div className={`shrink-0 w-13 h-13 min-w-[52px] min-h-[52px] rounded-xl ${due.bg} ${due.ring} flex flex-col items-center justify-center`}>
                        <span className={`text-[13px] font-bold leading-none ${due.color}`}>{due.top}</span>
                        {due.bottom && <span className={`text-[8px] leading-none mt-1 ${due.color} opacity-80 tracking-wide uppercase`}>{due.bottom}</span>}
                      </div>

                      {/* Order info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <p className={`text-[15px] font-semibold truncate leading-tight ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{order.customerName}</p>
                          <span className={`text-[12px] font-mono font-semibold shrink-0 ${light ? 'text-[#8B7355]' : 'text-[#C4A882]'}`}>{order.id}</span>
                          {alsoHere.length > 0 && (
                            <span
                              title={`${alsoHere.length} more ${alsoHere.length === 1 ? 'order' : 'orders'} still here: ${alsoHere.map(o => o.id).join(', ')}`}
                              className="shrink-0 self-center inline-flex items-center h-[18px] px-1.5 rounded-full border text-[10px] font-bold"
                              style={light
                                ? { background: 'rgba(139,115,85,0.14)', color: '#6B5540', borderColor: 'rgba(139,115,85,0.35)' }
                                : { background: 'rgba(196,168,130,0.14)', color: '#C4A882', borderColor: 'rgba(196,168,130,0.32)' }}
                            >
                              +{alsoHere.length}
                            </span>
                          )}
                          {unreadTexts > 0 && (
                            <span
                              title={`${unreadTexts} unread ${unreadTexts === 1 ? 'text' : 'texts'}`}
                              className="shrink-0 self-center inline-flex items-center gap-1 h-[18px] px-1.5 rounded-full bg-sky-500 text-white text-[10px] font-bold"
                            >
                              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                              </svg>
                              {unreadTexts}
                            </span>
                          )}
                        </div>
                        <p className={`text-[12px] mt-0.5 leading-tight ${light ? 'text-[#6B6358]' : 'text-[#A3A3A3]'}`}>{formatPhone(order.phone)}</p>
                        {activity && (
                          <p className="text-[11px] mt-1 leading-tight font-semibold">
                            {activity.dropoff && (
                              <span className={light ? 'text-[#8B7355]' : 'text-[#C4A882]'}>
                                Dropped off{activity.dropoffAt && ` ${timeOfDay(activity.dropoffAt)}`}
                              </span>
                            )}
                            {activity.dropoff && activity.pickup && <span className={light ? 'text-[#A89F94]' : 'text-[#8A8A8A]'}> · </span>}
                            {activity.pickupAt && (
                              <span className={light ? 'text-emerald-700' : 'text-emerald-400'}>Picked up {timeOfDay(activity.pickupAt)}</span>
                            )}
                          </p>
                        )}
                      </div>

                      {/* Status column — job status primary, payment secondary */}
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        {/* Primary: job status */}
                        <span className={`text-[11px] px-2.5 py-[3px] rounded-full font-semibold ${STATUS_CONFIG[theme][order.status]?.badge}`}>
                          {STATUS_CONFIG[theme][order.status]?.label}
                        </span>
                        {/* Secondary: payment */}
                        {order.paid ? (
                          <span className={`text-[9px] px-2 py-[2px] rounded-full font-medium border ${
                            light
                              ? 'bg-emerald-600/10 text-emerald-700 border-emerald-600/25'
                              : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          }`}>Paid</span>
                        ) : (
                          <span className={`text-[9px] px-2 py-[2px] rounded-full font-medium border ${
                            light
                              ? 'bg-black/[0.04] text-[#8A847C] border-black/[0.08]'
                              : 'bg-white/[0.04] text-[#8A8A8A] border-white/[0.07]'
                          }`}>Unpaid</span>
                        )}
                      </div>

                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={light ? '#C9C2B6' : '#333'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                        className={`shrink-0 transition-colors ${light ? 'group-hover:stroke-[#6B6358]' : 'group-hover:stroke-[#666]'}`}>
                        <polyline points="9 18 15 12 9 6"/>
                      </svg>
                    </div>
                  </button>
                )
              })}

              {/* Show more — only the first page is painted; search always covers everything */}
              {!loading && orders.length > visibleCount && (
                <button
                  onClick={() => setVisibleCount(c => c + PAGE_SIZE)}
                  className={`w-full h-11 rounded-2xl text-xs font-semibold border transition-all ${
                    light
                      ? 'bg-[#FDFAF5] border-black/[0.08] text-[#6B6358] hover:border-black/[0.16] hover:text-[#4A443C]'
                      : 'bg-[#111] border-white/[0.06] text-[#A3A3A3] hover:border-white/[0.12] hover:text-white'
                  }`}
                >
                  Show more — {Math.min(visibleCount, orders.length)} of {orders.length} shown
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {showSettings && (
        <SettingsPanel
          orders={allOrders}
          theme={theme}
          onClose={() => setShowSettings(false)}
          onOpenOrder={(o) => { setShowSettings(false); setFocusMessages(false); setSelected(o) }}
        />
      )}

      {showMessages && (
        <MessagesPanel theme={theme} onOpen={openThread} onClose={() => setShowMessages(false)} />
      )}

      {pickingDate && (
        <OrderDatePicker
          orders={allOrders}
          mode={dateFilter?.mode ?? dateMode}
          date={dateFilter?.date ?? ''}
          theme={theme}
          onApply={(mode, date) => { showDate(mode, date); setPickingDate(false) }}
          onClose={() => setPickingDate(false)}
        />
      )}

      {pickingActivityDay && shownDay && activityCalendar && (
        <DateCalendar
          value={shownDay}
          title="Drop-offs & pickups"
          counts={activityCalendar.totals}
          countUnit={{ one: 'drop-off or pickup', other: 'drop-offs & pickups' }}
          breakdown={day => {
            const c = activityCalendar.byDay[day] ?? { dropoffs: 0, pickups: 0 }
            return [
              { count: c.dropoffs, label: c.dropoffs === 1 ? 'drop-off' : 'drop-offs' },
              { count: c.pickups, label: c.pickups === 1 ? 'pickup' : 'pickups' },
            ]
          }}
          allowPast
          palette={light ? 'paper' : 'dark'}
          onSelect={day => { showActivityDay(day); setPickingActivityDay(false) }}
          onClose={() => setPickingActivityDay(false)}
        />
      )}

      {conversation && (
        <ConversationSheet thread={conversation} theme={theme} onClose={() => setConversation(null)} />
      )}

      <MessageToasts
        theme={theme}
        mutedPhone={selected ? phoneDigits(selected.phone) : conversation?.phone}
        onView={openThread}
      />
    </div>
  )
}
