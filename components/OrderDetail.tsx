'use client'

import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { Order } from '@/lib/types'
import { phoneDigits } from '@/lib/phone'
import { orderTimeline, TimelineTone, readyChange } from '@/lib/orderHistory'
import { RECEIVERS, TAILORS, sortTailors } from '@/lib/tailors'
import SMSModal from './SMSModal'
import TestSmsDialog from './TestSmsDialog'
import PrintTicket from './PrintTicket'
import MessageThread from './MessageThread'

type Theme = 'dark' | 'light'

interface Props {
  order: Order
  onBack: () => void
  onUpdate: (order: Order) => void
  theme?: Theme
  focusMessages?: boolean // scroll to the customer's texts on open (opened from a new-text alert)
  alsoHere?: Order[]      // this customer's other orders still in the shop
  onOpenOrder?: (order: Order) => void
}

function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10)
    return `(${digits.slice(0,3)}) ${digits.slice(3,6)}-${digits.slice(6)}`
  if (digits.length === 11 && digits[0] === '1')
    return `+1 (${digits.slice(1,4)}) ${digits.slice(4,7)}-${digits.slice(7)}`
  return raw
}

function formatDate(iso: string) {
  if (!iso) return '—'
  const d = new Date(iso + 'T00:00:00')
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

// "Oct 2, 2026, 3:15 PM"
function formatWhen(iso: string) {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  })
}

// History entry colors — texts sky, pickups violet (like their buttons), undone pickups amber
const HISTORY_TONES: Record<Theme, Record<TimelineTone, { text: string; dot: string }>> = {
  dark: {
    neutral: { text: 'text-[#888]',               dot: 'bg-[#555]' },
    text:    { text: 'text-sky-300/90',           dot: 'bg-sky-400' },
    pickup:  { text: 'text-violet-300',           dot: 'bg-violet-400' },
    undo:    { text: 'text-amber-300 font-semibold', dot: 'bg-amber-400' },
  },
  light: {
    neutral: { text: 'text-[#6B6358]',            dot: 'bg-[#A89F94]' },
    text:    { text: 'text-sky-700',              dot: 'bg-sky-600' },
    pickup:  { text: 'text-violet-700',           dot: 'bg-violet-600' },
    undo:    { text: 'text-amber-800 font-semibold', dot: 'bg-amber-600' },
  },
}

const STATUS_CONFIG: Record<Theme, Record<string, { label: string; badge: string }>> = {
  dark: {
    active:    { label: 'Active',    badge: 'bg-amber-500/12 text-amber-300 border-amber-500/25' },
    notified:  { label: 'Ready',     badge: 'bg-sky-500/12 text-sky-300 border-sky-500/25' },
    completed: { label: 'Completed', badge: 'bg-white/[0.06] text-[#888] border-white/[0.1]' },
  },
  light: {
    active:    { label: 'Active',    badge: 'bg-amber-500/15 text-amber-800 border-amber-600/30' },
    notified:  { label: 'Ready',     badge: 'bg-sky-500/12 text-sky-700 border-sky-600/30' },
    completed: { label: 'Completed', badge: 'bg-black/[0.05] text-[#6B6358] border-black/[0.10]' },
  },
}

// Completed-action button colors — makes "already done" obvious at a glance
type ActiveColor = 'neutral' | 'emerald' | 'sky' | 'violet'
const ACTIVE_STYLES: Record<Theme, Record<ActiveColor, string>> = {
  dark: {
    neutral: 'bg-white/[0.08] border-white/[0.15] text-white',
    emerald: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
    sky:     'bg-sky-500/10 border-sky-500/30 text-sky-300',
    violet:  'bg-violet-500/10 border-violet-500/30 text-violet-300',
  },
  light: {
    neutral: 'bg-black/[0.06] border-black/[0.20] text-[#1C1A18]',
    emerald: 'bg-emerald-600/10 border-emerald-600/35 text-emerald-700',
    sky:     'bg-sky-500/12 border-sky-600/35 text-sky-700',
    violet:  'bg-violet-500/10 border-violet-600/35 text-violet-700',
  },
}

// Optional "Tailor" detail: tap to drop down the names, tick any number, OK saves
function TailorField({ value, theme, saving, onSave }: {
  value: string[]
  theme: Theme
  saving: boolean
  onSave: (names: string[]) => void
}) {
  const light = theme === 'light'
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string[]>(value)
  const names = sortTailors(value)
  const unchanged = sortTailors(picked).join() === names.join()

  function toggle(name: string) {
    setPicked(p => p.includes(name) ? p.filter(n => n !== name) : [...p, name])
  }

  return (
    <div className={`border-b ${light ? 'border-black/[0.06]' : 'border-white/[0.05]'}`}>
      <button
        type="button"
        onClick={() => { setPicked(value); setOpen(o => !o) }}
        aria-expanded={open}
        className="w-full flex justify-between items-center gap-3 py-2.5 min-h-[44px] text-left"
      >
        <span className={`text-sm ${light ? 'text-[#6B6358]' : 'text-[#888]'}`}>Tailor</span>
        <span className="flex items-center gap-2 min-w-0">
          {saving ? (
            <svg className={`animate-spin ${light ? 'text-[#8A847C]' : 'text-[#999]'}`} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
          ) : names.length > 0 ? (
            <span className={`text-sm font-semibold text-right ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{names.join(', ')}</span>
          ) : (
            <span className={`text-sm italic ${light ? 'text-[#A89F94]' : 'text-[#8A8A8A]'}`}>Not set</span>
          )}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={light ? '#8A847C' : '#666'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
            className="shrink-0 transition-transform" style={{ transform: open ? 'rotate(180deg)' : undefined }}>
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>

      {open && (
        <div className={`mb-3 rounded-xl border p-2 ${light ? 'bg-black/[0.03] border-black/[0.08]' : 'bg-white/[0.03] border-white/[0.06]'}`}>
          <div className="grid grid-cols-2 gap-1.5">
            {TAILORS.map(name => {
              const on = picked.includes(name)
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggle(name)}
                  aria-pressed={on}
                  className={`h-12 px-3 rounded-lg border flex items-center gap-3 text-sm font-medium transition-colors ${
                    on
                      ? (light ? 'bg-[#8B7355]/[0.10] border-[#8B7355]/45 text-[#5C4A33]' : 'bg-[#C4A882]/[0.12] border-[#C4A882]/40 text-[#E8D7BE]')
                      : (light ? 'border-black/[0.10] text-[#4A443C] hover:border-black/[0.22]' : 'border-white/[0.08] text-[#bbb] hover:border-white/[0.16]')
                  }`}
                >
                  <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                    on
                      ? (light ? 'bg-[#8B7355] border-[#8B7355]' : 'bg-[#C4A882] border-[#C4A882]')
                      : (light ? 'border-black/[0.25]' : 'border-white/[0.25]')
                  }`}>
                    {on && (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={light ? '#fff' : '#141414'} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </span>
                  {name}
                </button>
              )
            })}
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className={`h-11 px-4 rounded-xl text-sm font-semibold transition-colors ${light ? 'text-[#4A443C] hover:bg-black/[0.05]' : 'text-[#bbb] hover:bg-white/[0.05]'}`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => { if (!unchanged) onSave(sortTailors(picked)); setOpen(false) }}
              className={`h-11 px-6 rounded-xl text-sm font-semibold ${light ? 'bg-[#1C1A18] text-[#F6F1E9]' : 'bg-white text-black'}`}
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function OrderDetail({ order: initialOrder, onBack, onUpdate, theme = 'dark', focusMessages = false, alsoHere = [], onOpenOrder }: Props) {
  const [order, setOrder] = useState(initialOrder)
  const [showSMS, setShowSMS] = useState(false)
  const [smsSentCount, setSmsSentCount] = useState(0) // reloads the conversation after a text goes out from here
  const [testSms, setTestSms] = useState(false)       // Test SMS: send the first text again
  const [showPrint, setShowPrint] = useState(false)
  const [confirmPickup, setConfirmPickup] = useState(false)
  const [loadingAction, setLoadingAction] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState({
    customerName: initialOrder.customerName,
    phone:        initialOrder.phone,
    dropoffDate:  initialOrder.dropoffDate,
    dueDate:      initialOrder.dueDate,
    totalAmount:  initialOrder.totalAmount != null ? String(initialOrder.totalAmount) : '',
    notes:        initialOrder.notes ?? '',
    receivedBy:   initialOrder.receivedBy ?? '',
  })

  const light = theme === 'light'
  const panelRef = useRef<HTMLDivElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = panelRef.current
    gsap.fromTo(el, { x: 30, opacity: 0 }, { x: 0, opacity: 1, duration: 0.35, ease: 'power3.out' })
    // Kill any in-flight tween on unmount so a detached goBack callback can't fire afterwards
    return () => { if (el) gsap.killTweensOf(el) }
  }, [])

  // Opened for a new text — bring the conversation into view once the panel has slid in
  useEffect(() => {
    if (!focusMessages) return
    const timer = setTimeout(() => messagesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 400)
    return () => clearTimeout(timer)
  }, [focusMessages])

  function goBack() {
    gsap.to(panelRef.current, {
      x: 20, opacity: 0, duration: 0.2, ease: 'power2.in',
      onComplete: onBack,
    })
  }

  async function saveEdits() {
    setLoadingAction('edit')
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: editForm.customerName.trim(),
          phone:        editForm.phone.trim(),
          dropoffDate:  editForm.dropoffDate,
          dueDate:      editForm.dueDate,
          totalAmount:  editForm.totalAmount !== '' ? parseFloat(editForm.totalAmount) : null,
          notes:        editForm.notes,
          receivedBy:   editForm.receivedBy || null,
        }),
      })
      if (!res.ok) return
      const updated: Order = await res.json()
      setOrder(updated)
      onUpdate(updated)
      setEditing(false)
    } finally {
      setLoadingAction(null)
    }
  }

  // Mark ready by hand (the customer asked for a call), or undo an accidental tap
  function setReady(ready: boolean) {
    patchOrder(readyChange(order, ready, new Date().toISOString()), 'ready')
  }

  async function patchOrder(payload: Record<string, unknown>, actionKey: string) {
    setLoadingAction(actionKey)
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) return
      const updated: Order = await res.json()
      setOrder(updated)
      onUpdate(updated)
    } finally {
      setLoadingAction(null)
    }
  }

  function ActionButton({
    label,
    icon,
    actionKey,
    onClick,
    active,
    activeColor = 'neutral',
    disabled,
  }: {
    label: string
    icon: React.ReactNode
    actionKey: string
    onClick: () => void
    active?: boolean
    activeColor?: ActiveColor
    disabled?: boolean
  }) {
    const isLoading = loadingAction === actionKey
    return (
      <button
        onClick={onClick}
        disabled={!!disabled || isLoading}
        className={`flex items-center gap-2 h-11 px-4 rounded-xl border text-sm font-medium transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
          active
            ? ACTIVE_STYLES[theme][activeColor]
            : (light
                ? 'bg-transparent border-black/[0.12] text-[#6B6358] hover:border-black/[0.25] hover:text-[#1C1A18]'
                : 'bg-transparent border-white/[0.08] text-[#A3A3A3] hover:border-white/[0.16] hover:text-white')
        }`}
      >
        {isLoading ? (
          <svg className="animate-spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
          </svg>
        ) : (
          icon
        )}
        {label}
      </button>
    )
  }

  return (
    <>
      <div ref={panelRef} className="flex flex-col h-full" style={{ opacity: 0 }}>
        {/* Top bar */}
        <div className={`flex items-center justify-between px-6 py-5 border-b ${light ? 'border-black/[0.08]' : 'border-white/[0.06]'}`}>
          <button
            onClick={goBack}
            className={`flex items-center gap-1.5 text-sm font-medium h-10 px-3.5 rounded-xl border transition-all ${
              light
                ? 'text-[#4A443C] bg-[#FDFAF5] border-black/[0.15] hover:border-black/[0.30] hover:text-[#1C1A18]'
                : 'text-[#bbb] bg-white/[0.03] border-white/[0.12] hover:border-white/[0.25] hover:text-white'
            }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Back
          </button>
          <div className="flex items-center gap-2">
            <span className={`font-mono text-sm font-semibold ${light ? 'text-[#8B7355]' : 'text-[#C4A882]'}`}>{order.id}</span>
            <span className={`text-[11px] px-2.5 py-[3px] rounded-full border font-semibold ${STATUS_CONFIG[theme][order.status]?.badge}`}>
              {STATUS_CONFIG[theme][order.status]?.label}
            </span>
            {/* Mark ready without a text, for customers who ask to be called. Tapping again puts it back. */}
            {!order.pickedUp && !editing && (
              <button
                onClick={() => setReady(order.status !== 'notified')}
                disabled={loadingAction === 'ready'}
                title={order.status === 'notified'
                  ? 'Put this order back to where it was'
                  : 'Mark ready without sending a text'}
                className="text-xs px-3.5 py-1.5 rounded-full border font-semibold transition-all disabled:opacity-50"
                style={order.status === 'notified'
                  ? (light
                      ? { background: 'rgba(2,132,199,0.10)', borderColor: 'rgba(2,132,199,0.35)', color: '#0369a1' }
                      : { background: 'rgba(56,189,248,0.12)', borderColor: 'rgba(56,189,248,0.30)', color: '#7dd3fc' })
                  : (light
                      ? { background: 'transparent', borderColor: 'rgba(0,0,0,0.15)', color: '#6B6358' }
                      : { background: 'transparent', borderColor: 'rgba(255,255,255,0.12)', color: '#888' })}
              >
                {order.status === 'notified' ? 'Undo Ready' : 'Mark Ready'}
              </button>
            )}
            {/* Send the first text again, e.g. after fixing a mistyped number (hidden while editing: it uses the saved number) */}
            {order.smsConsent && !editing && phoneDigits(order.phone).length === 10 && (
              <button
                onClick={() => setTestSms(true)}
                title="Send the order’s first text again"
                className="text-xs px-3.5 py-1.5 rounded-full border font-semibold transition-all"
                style={light
                  ? { background: 'transparent', borderColor: 'rgba(0,0,0,0.15)', color: '#6B6358' }
                  : { background: 'transparent', borderColor: 'rgba(255,255,255,0.12)', color: '#888' }}
              >
                Test SMS
              </button>
            )}
            <button
              onClick={() => {
                if (editing) { setEditing(false) }
                else { setEditForm({ customerName: order.customerName, phone: order.phone, dropoffDate: order.dropoffDate, dueDate: order.dueDate, totalAmount: order.totalAmount != null ? String(order.totalAmount) : '', notes: order.notes ?? '', receivedBy: order.receivedBy ?? '' }); setEditing(true) }
              }}
              className="text-xs px-3.5 py-1.5 rounded-full border font-semibold transition-all"
              style={editing
                ? (light
                    ? { background: 'rgba(0,0,0,0.08)',      borderColor: 'rgba(0,0,0,0.25)',      color: '#1C1A18' }
                    : { background: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.2)', color: '#fff' })
                : (light
                    ? { background: 'transparent', borderColor: 'rgba(0,0,0,0.15)',      color: '#6B6358' }
                    : { background: 'transparent', borderColor: 'rgba(255,255,255,0.12)', color: '#888' })
              }
            >
              {editing ? 'Cancel' : 'Edit'}
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {/* Details */}
          <div className="space-y-0">
            {editing ? (
              <div className="space-y-3">
                {[
                  { label: 'Customer',     key: 'customerName', type: 'text'   },
                  { label: 'Phone',        key: 'phone',        type: 'tel'    },
                  { label: 'Drop-off Date',key: 'dropoffDate',  type: 'date'   },
                  { label: 'Due Date',     key: 'dueDate',      type: 'date'   },
                  { label: 'Total Amount', key: 'totalAmount',  type: 'number' },
                ].map(({ label, key, type }) => (
                  <div key={key}>
                    <p className={`text-[10px] uppercase tracking-widest mb-1 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>{label}</p>
                    <input
                      type={type}
                      value={editForm[key as keyof typeof editForm]}
                      onChange={e => setEditForm(f => ({ ...f, [key]: e.target.value }))}
                      className={`w-full border rounded-xl px-4 py-2.5 text-sm outline-none transition-colors ${
                        light
                          ? 'bg-black/[0.04] border-black/[0.12] text-[#1C1A18] focus:border-black/[0.35]'
                          : 'bg-white/[0.06] border-white/[0.12] text-white focus:border-white/[0.3]'
                      }`}
                      step={type === 'number' ? '0.01' : undefined}
                    />
                  </div>
                ))}
                {/* Who took it in — tap the selected name again to clear it */}
                <div>
                  <p className={`text-[10px] uppercase tracking-widest mb-1 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>Received by</p>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2" role="group" aria-label="Received by">
                    {[...RECEIVERS, ...(editForm.receivedBy && !RECEIVERS.includes(editForm.receivedBy) ? [editForm.receivedBy] : [])].map(name => {
                      const picked = editForm.receivedBy === name
                      return (
                        <button key={name} type="button" aria-pressed={picked}
                          onClick={() => setEditForm(f => ({ ...f, receivedBy: f.receivedBy === name ? '' : name }))}
                          className={`h-11 rounded-xl border text-sm font-semibold transition-colors ${
                            picked
                              ? (light ? 'bg-[#1C1A18] border-[#1C1A18] text-[#F6F1E9]' : 'bg-white border-white text-black')
                              : (light ? 'bg-black/[0.04] border-black/[0.12] text-[#6B6358]' : 'bg-white/[0.06] border-white/[0.12] text-[#A3A3A3]')
                          }`}
                        >
                          {name}
                        </button>
                      )
                    })}
                  </div>
                </div>
                <div>
                  <p className={`text-[10px] uppercase tracking-widest mb-1 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>Notes</p>
                  <textarea
                    value={editForm.notes}
                    onChange={e => setEditForm(f => ({ ...f, notes: e.target.value }))}
                    rows={3}
                    maxLength={1000}
                    placeholder="Add notes about this order…"
                    className={`w-full border rounded-xl px-4 py-2.5 text-sm outline-none transition-colors resize-none leading-relaxed ${
                      light
                        ? 'bg-black/[0.04] border-black/[0.12] text-[#1C1A18] placeholder-[#A89F94] focus:border-black/[0.35]'
                        : 'bg-white/[0.06] border-white/[0.12] text-white placeholder-[#8A8A8A] focus:border-white/[0.3]'
                    }`}
                  />
                  <p className={`text-[10px] text-right mt-0.5 ${light ? 'text-[#A89F94]' : 'text-[#8A8A8A]'}`}>{editForm.notes.length}/1000</p>
                </div>
                <button
                  onClick={saveEdits}
                  disabled={loadingAction === 'edit'}
                  className={`w-full h-11 rounded-xl text-sm font-semibold mt-1 disabled:opacity-50 flex items-center justify-center gap-2 ${
                    light ? 'bg-[#1C1A18] text-[#F6F1E9]' : 'bg-white text-black'
                  }`}
                >
                  {loadingAction === 'edit'
                    ? <svg className="animate-spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                    : null}
                  {loadingAction === 'edit' ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            ) : (
              <>
                {[
                  { label: 'Customer',     value: order.customerName },
                  { label: 'Phone',        value: formatPhone(order.phone) },
                  { label: 'Drop-off Date',value: formatDate(order.dropoffDate) },
                  { label: 'Due Date',     value: formatDate(order.dueDate) },
                  ...(order.totalAmount != null ? [{ label: 'Total Amount', value: `$${order.totalAmount.toFixed(2)}` }] : []),
                ].map(({ label, value }) => (
                  <div key={label} className={`flex justify-between items-center py-2.5 border-b last:border-0 ${light ? 'border-black/[0.06]' : 'border-white/[0.05]'}`}>
                    <span className={`text-sm ${light ? 'text-[#6B6358]' : 'text-[#888]'}`}>{label}</span>
                    <span className={`text-sm font-semibold ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{value}</span>
                  </div>
                ))}
                <div className={`flex justify-between items-center py-2.5 border-b ${light ? 'border-black/[0.06]' : 'border-white/[0.05]'}`}>
                  <span className={`text-sm ${light ? 'text-[#6B6358]' : 'text-[#888]'}`}>Received by</span>
                  {order.receivedBy
                    ? <span className={`text-sm font-semibold ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{order.receivedBy}</span>
                    : <span className={`text-sm italic ${light ? 'text-[#A89F94]' : 'text-[#8A8A8A]'}`}>Not set</span>}
                </div>
                <TailorField
                  value={order.tailors ?? []}
                  theme={theme}
                  saving={loadingAction === 'tailors'}
                  onSave={names => patchOrder({ tailors: names }, 'tailors')}
                />
                <div className={`mt-3 rounded-xl border px-4 py-3 ${light ? 'bg-black/[0.03] border-black/[0.08]' : 'bg-white/[0.03] border-white/[0.06]'}`}>
                  <p className={`text-[10px] uppercase tracking-widest font-medium mb-1 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>Notes</p>
                  {order.notes?.trim() ? (
                    <p className={`text-sm whitespace-pre-wrap break-words leading-relaxed ${light ? 'text-[#1C1A18]' : 'text-white'}`}>{order.notes}</p>
                  ) : (
                    <p className={`text-sm italic ${light ? 'text-[#A89F94]' : 'text-[#8A8A8A]'}`}>No notes — tap Edit to add</p>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Status badges */}
          <div className="flex gap-2 flex-wrap">
            {order.paid ? (
              <span className={`text-xs px-3 py-1 rounded-full border font-medium ${
                light
                  ? 'bg-emerald-600/10 text-emerald-700 border-emerald-600/25'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              }`}>
                Paid
              </span>
            ) : (
              <span className={`text-xs px-3 py-1 rounded-full border font-medium ${
                light
                  ? 'bg-black/[0.04] text-[#8A847C] border-black/[0.09]'
                  : 'bg-white/[0.05] text-[#A3A3A3] border-white/[0.09]'
              }`}>
                Unpaid
              </span>
            )}
            {order.pickedUp && (
              <span className={`text-xs px-3 py-1 rounded-full border font-medium ${
                light
                  ? 'bg-black/[0.05] text-[#6B6358] border-black/[0.10]'
                  : 'bg-white/[0.06] text-[#888] border-white/[0.1]'
              }`}>
                Picked Up
              </span>
            )}
            {order.smsConsent ? (
              <span className={`text-xs px-3 py-1 rounded-full border font-medium ${
                light
                  ? 'bg-sky-500/10 text-sky-700 border-sky-600/25'
                  : 'bg-sky-500/10 text-sky-400 border-sky-500/20'
              }`}>
                SMS Consent ✓
              </span>
            ) : (
              <span className={`text-xs px-3 py-1 rounded-full border font-medium ${
                light
                  ? 'bg-black/[0.04] text-[#8A847C] border-black/[0.09]'
                  : 'bg-white/[0.05] text-[#A3A3A3] border-white/[0.09]'
              }`}>
                No SMS Consent
              </span>
            )}
          </div>

          {/* The customer's other orders still in the shop — tap one to open it */}
          {alsoHere.length > 0 && (
            <div>
              <p className={`text-[10px] uppercase tracking-[0.18em] font-medium mb-3 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>
                Also still here ({alsoHere.length})
              </p>
              <div className="space-y-2">
                {alsoHere.map(o => (
                  <button
                    key={o.id}
                    onClick={() => onOpenOrder?.(o)}
                    className={`w-full flex items-center gap-3 h-12 px-3.5 rounded-xl border text-left transition-colors ${
                      light
                        ? 'bg-black/[0.02] border-black/[0.10] hover:bg-black/[0.05]'
                        : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className={`font-mono text-sm font-semibold shrink-0 ${light ? 'text-[#8B7355]' : 'text-[#C4A882]'}`}>{o.id}</span>
                    <span className={`text-[11px] px-2.5 py-[3px] rounded-full border font-semibold shrink-0 ${STATUS_CONFIG[theme][o.status]?.badge}`}>
                      {STATUS_CONFIG[theme][o.status]?.label}
                    </span>
                    <span className={`flex-1 min-w-0 truncate text-xs ${light ? 'text-[#6B6358]' : 'text-[#A3A3A3]'}`}>
                      Due {formatDate(o.dueDate)}
                    </span>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={light ? '#A89F94' : '#666'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                      <polyline points="9 18 15 12 9 6"/>
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Actions */}
          <div>
            <p className={`text-[10px] uppercase tracking-[0.18em] font-medium mb-3 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>Actions</p>
            <div className="grid grid-cols-2 gap-2">
              <ActionButton
                label={order.paid ? 'Paid ✓' : 'Mark Paid'}
                actionKey="paid"
                active={order.paid}
                activeColor="emerald"
                icon={
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="1" x2="12" y2="23" />
                    <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                  </svg>
                }
                onClick={() => patchOrder({ paid: !order.paid }, 'paid')}
              />
              {order.smsConsent ? (
                <ActionButton
                  label="Send SMS"
                  actionKey="sms"
                  icon={
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                  }
                  onClick={() => setShowSMS(true)}
                />
              ) : (
                <ActionButton
                  label={order.status === 'notified' ? 'Called ✓' : 'Mark Called'}
                  actionKey="called"
                  active={order.status === 'notified'}
                  activeColor="sky"
                  icon={
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.15 13a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.07 2H6a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 17z"/>
                    </svg>
                  }
                  onClick={() => setReady(order.status !== 'notified')}
                />
              )}
              <ActionButton
                label={order.pickedUp ? 'Picked Up ✓' : 'Mark Picked Up'}
                actionKey="pickedUp"
                active={order.pickedUp}
                activeColor="violet"
                icon={
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                }
                onClick={() => {
                  // Confirm before marking picked up; un-marking needs no prompt
                  // (the server puts back the status it had before and notes it in History)
                  if (!order.pickedUp) { setConfirmPickup(true); return }
                  patchOrder({ pickedUp: false }, 'pickedUp')
                }}
              />
              <ActionButton
                label="Reprint"
                actionKey="print"
                icon={
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="6 9 6 2 18 2 18 9" />
                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                    <rect x="6" y="14" width="12" height="8" />
                  </svg>
                }
                onClick={() => setShowPrint(true)}
              />
            </div>
          </div>

          {/* Texts with the customer (needs a full phone number) */}
          {phoneDigits(order.phone).length >= 10 && (
            <div ref={messagesRef} className="scroll-mt-4">
              <p className={`text-[10px] uppercase tracking-[0.18em] font-medium mb-3 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>Messages</p>
              <MessageThread
                phone={phoneDigits(order.phone)}
                orderId={order.id}
                customerName={order.customerName}
                theme={theme}
                reloadKey={smsSentCount}
              />
            </div>
          )}

          {/* History — everything that happened to this order, oldest first */}
          <div className={`pt-4 border-t ${light ? 'border-black/[0.08]' : 'border-white/[0.06]'}`}>
            <p className={`text-[10px] uppercase tracking-[0.18em] font-medium mb-3 ${light ? 'text-[#8A847C]' : 'text-[#8A8A8A]'}`}>History</p>
            <div className="space-y-2">
              {orderTimeline(order).map((entry, i) => (
                <div key={`${entry.at}-${i}`} className="flex items-center justify-between gap-3">
                  <span className={`flex items-center gap-2 text-xs ${HISTORY_TONES[theme][entry.tone].text}`}>
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${HISTORY_TONES[theme][entry.tone].dot}`} />
                    {entry.label}
                  </span>
                  <span className={`text-xs shrink-0 ${light ? 'text-[#4A443C]' : 'text-[#aaa]'}`}>
                    {formatWhen(entry.at)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {showSMS && (
        <SMSModal
          order={order}
          onClose={() => setShowSMS(false)}
          onSent={(updated) => {
            setOrder(updated)
            onUpdate(updated)
            setShowSMS(false)
            setSmsSentCount(n => n + 1)
          }}
        />
      )}

      {testSms && (
        <TestSmsDialog
          order={order}
          theme={theme}
          onClose={() => setTestSms(false)}
          onSent={() => {
            setTestSms(false)
            setSmsSentCount(n => n + 1) // the text shows in Messages with its Delivered / Not delivered label
            messagesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
        />
      )}

      {showPrint && (
        <PrintTicket
          order={order}
          onPrint={() => window.print()}
          onClose={() => setShowPrint(false)}
        />
      )}

      {/* Pickup confirmation — guards against marking an order collected
          before the garments have actually been checked over */}
      {confirmPickup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setConfirmPickup(false) }}
        >
          <div
            className="w-full max-w-sm rounded-2xl p-6 shadow-2xl border"
            style={light
              ? { background: '#F6F1E9', borderColor: 'rgba(0,0,0,0.10)' }
              : { background: '#141414', borderColor: '#2a2a2a' }}
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={light ? { background: 'rgba(139,92,246,0.12)' } : { background: 'rgba(139,92,246,0.15)' }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={light ? '#6D28D9' : '#c4b5fd'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </div>
                <p className="text-base font-semibold" style={{ color: light ? '#1C1A18' : '#fff' }}>
                  Mark as picked up?
                </p>
              </div>
              <button
                onClick={() => setConfirmPickup(false)}
                aria-label="Close"
                className="w-10 h-10 -mt-1 -mr-1 shrink-0 rounded-full flex items-center justify-center transition-colors"
                style={{ color: light ? '#A89F94' : '#666' }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <p className="text-sm leading-relaxed mb-5" style={{ color: light ? '#4A443C' : '#aaa' }}>
              Did you check that all the items are there and in good condition?
            </p>

            <button
              onClick={() => {
                setConfirmPickup(false)
                patchOrder({ pickedUp: true, status: 'completed' }, 'pickedUp')
              }}
              className="w-full h-12 rounded-xl text-sm font-semibold border transition-colors"
              style={light
                ? { background: '#6D28D9', borderColor: '#6D28D9', color: '#fff' }
                : { background: '#7c3aed', borderColor: '#7c3aed', color: '#fff' }}
            >
              Yes, picked up
            </button>
          </div>
        </div>
      )}
    </>
  )
}
