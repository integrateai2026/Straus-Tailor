// How much work each tailor has done, for Settings → Work by tailor
import type { Order } from './types'

/** Which date an order is counted on */
export type DateBasis = 'ready' | 'dropoff'

export const DATE_BASIS: Record<DateBasis, { label: string; note: string }> = {
  ready:   { label: 'Ready',      note: 'by the day it was ready' },
  dropoff: { label: 'Dropped off', note: 'by drop-off date' },
}

export interface TailorRow {
  name: string
  orders: number        // orders they are credited on
  amount: number        // their share of those orders' money
  noPrice: number       // of those, how many have no price recorded
}

export interface WorkSummary {
  rows: TailorRow[]     // most money first
  orders: number        // orders in range with a tailor on them
  amount: number        // their money, all tailors together
  noPrice: number       // orders in range with a tailor but no price
  unassigned: number    // orders in range with nobody set
  noDate: number        // tailored orders left out: no date of this kind at all
}

/** A timestamp's day in the shop's own time, not UTC — an order finished at 6pm stays on that day */
function localDay(ts: string): string {
  const d = new Date(ts)
  if (isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * The day an order first became ready — the day the work was finished.
 * Covers both ways it happens: a ready text was sent, or the Ready button was pressed
 * because the customer asked for a call. null if it has never been ready.
 */
export function readyDay(o: Order): string | null {
  const stamps: string[] = [...(o.notifiedAt ?? [])]
  const marked = (Array.isArray(o.history) ? o.history : []).find(e => e.event === 'marked_ready')
  if (marked?.at) stamps.push(marked.at)
  if (!stamps.length) return null
  stamps.sort()
  return localDay(stamps[0]) || null
}

/** The day an order counts on, for the chosen basis */
export function orderDay(o: Order, basis: DateBasis): string | null {
  return basis === 'ready' ? readyDay(o) : (o.dropoffDate || null)
}

/**
 * Work by tailor over a period.
 * `from`/`to` are YYYY-MM-DD and inclusive; empty means no limit on that end.
 *
 * An order shared by two tailors counts as one order for each of them, and its
 * money is split evenly between them, so the amounts still add up to what the
 * shop took in rather than counting a shared order twice.
 */
export function workByTailor(orders: Order[], from = '', to = '', basis: DateBasis = 'ready'): WorkSummary {
  const inRange = (d: string) => (!from || d >= from) && (!to || d <= to)

  const byName = new Map<string, TailorRow>()
  const summary: WorkSummary = { rows: [], orders: 0, amount: 0, noPrice: 0, unassigned: 0, noDate: 0 }

  for (const o of orders) {
    const names = o.tailors ?? []
    const day = orderDay(o, basis)

    if (!day) {
      // No date of this kind. Only worth mentioning when somebody's work is being left out.
      if (names.length) summary.noDate++
      continue
    }
    if (!inRange(day)) continue
    if (!names.length) { summary.unassigned++; continue }

    const priced = typeof o.totalAmount === 'number' && isFinite(o.totalAmount)
    const share = priced ? (o.totalAmount as number) / names.length : 0

    summary.orders++
    summary.amount += priced ? (o.totalAmount as number) : 0
    if (!priced) summary.noPrice++

    for (const name of names) {
      const row = byName.get(name) ?? { name, orders: 0, amount: 0, noPrice: 0 }
      row.orders++
      row.amount += share
      if (!priced) row.noPrice++
      byName.set(name, row)
    }
  }

  summary.rows = [...byName.values()].sort((a, b) => b.amount - a.amount || b.orders - a.orders || a.name.localeCompare(b.name))
  return summary
}

/** How many tailored orders fall on each day, for the numbers under the calendar */
export function tailoredByDay(orders: Order[], basis: DateBasis): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const o of orders) {
    if (!o.tailors?.length) continue
    const day = orderDay(o, basis)
    if (day) counts[day] = (counts[day] ?? 0) + 1
  }
  return counts
}

/** First and last day of a month, as YYYY-MM-DD in the shop's own time */
export function monthRange(d: Date): { from: string; to: string } {
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  return { from: iso(new Date(d.getFullYear(), d.getMonth(), 1)), to: iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)) }
}

export type PeriodKey = 'month' | 'lastMonth' | 'year' | 'all'

/** The periods offered in Settings, worked out from today */
export function periodRange(key: PeriodKey, now = new Date()): { from: string; to: string; label: string } {
  const year = now.getFullYear()
  if (key === 'month')     return { ...monthRange(now), label: now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) }
  if (key === 'lastMonth') {
    const prev = new Date(year, now.getMonth() - 1, 1)
    return { ...monthRange(prev), label: prev.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) }
  }
  if (key === 'year')      return { from: `${year}-01-01`, to: `${year}-12-31`, label: String(year) }
  return { from: '', to: '', label: 'All time' }
}

/** The price on an order, or 0 when none was ever put in */
function priceOf(o: Order): number {
  return typeof o.totalAmount === 'number' && isFinite(o.totalAmount) ? o.totalAmount : 0
}

export interface UnpaidSummary {
  owed: Order[]          // gone from the shop and never paid — the money actually out the door
  waiting: Order[]       // still here, so payment is simply not due yet
  owedAmount: number
  waitingAmount: number
  noPrice: number        // unpaid orders with no price on them at all
}

/**
 * Unpaid orders in a period, by drop-off date.
 * Split by whether the garment has left, because the two mean very different
 * things: one is money owed, the other is just an order waiting to be collected.
 */
export function unpaidOrders(orders: Order[], from = '', to = ''): UnpaidSummary {
  const out: UnpaidSummary = { owed: [], waiting: [], owedAmount: 0, waitingAmount: 0, noPrice: 0 }
  for (const o of orders) {
    if (o.paid) continue
    const day = o.dropoffDate
    if (!day || (from && day < from) || (to && day > to)) continue
    if (typeof o.totalAmount !== 'number') out.noPrice++
    if (o.pickedUp) { out.owed.push(o); out.owedAmount += priceOf(o) }
    else { out.waiting.push(o); out.waitingAmount += priceOf(o) }
  }
  // Most recently gone first — the ones worth chasing are the freshest
  out.owed.sort((a, b) => (b.pickedUpAt ?? '').localeCompare(a.pickedUpAt ?? ''))
  out.waiting.sort((a, b) => (a.dropoffDate ?? '').localeCompare(b.dropoffDate ?? ''))
  return out
}

export interface OverallSummary {
  orders: number
  amount: number
  withTailor: number
  withTailorAmount: number
  withoutTailor: number
  withoutTailorAmount: number
  noPrice: number
}

/**
 * Every order in a period, by drop-off date — the one date they all have —
 * whether or not a tailor was ever recorded on it.
 */
export function overallTotals(orders: Order[], from = '', to = ''): OverallSummary {
  const out: OverallSummary = {
    orders: 0, amount: 0, withTailor: 0, withTailorAmount: 0,
    withoutTailor: 0, withoutTailorAmount: 0, noPrice: 0,
  }
  for (const o of orders) {
    const day = o.dropoffDate
    if (!day || (from && day < from) || (to && day > to)) continue
    const price = priceOf(o)
    out.orders++
    out.amount += price
    if (typeof o.totalAmount !== 'number') out.noPrice++
    if (o.tailors?.length) { out.withTailor++; out.withTailorAmount += price }
    else { out.withoutTailor++; out.withoutTailorAmount += price }
  }
  return out
}

export interface MonthRow {
  month: string      // YYYY-MM
  label: string      // "Sep"
  orders: number
  amount: number
}

export interface AnnualReport {
  year: number
  months: MonthRow[]  // all twelve, in order, so a quiet month shows as quiet
  orders: number
  amount: number
  noPrice: number
  busiest: number     // the largest month's amount, for drawing the bars
}

/** Every month of one year, by drop-off date */
export function annualReport(orders: Order[], year: number): AnnualReport {
  const months: MonthRow[] = Array.from({ length: 12 }, (_, i) => ({
    month: `${year}-${String(i + 1).padStart(2, '0')}`,
    label: new Date(year, i, 1).toLocaleDateString('en-US', { month: 'short' }),
    orders: 0,
    amount: 0,
  }))
  const out: AnnualReport = { year, months, orders: 0, amount: 0, noPrice: 0, busiest: 0 }

  for (const o of orders) {
    const day = o.dropoffDate
    if (!day || day.slice(0, 4) !== String(year)) continue
    const i = Number(day.slice(5, 7)) - 1
    if (i < 0 || i > 11) continue
    const price = priceOf(o)
    months[i].orders++
    months[i].amount += price
    out.orders++
    out.amount += price
    if (typeof o.totalAmount !== 'number') out.noPrice++
  }
  out.busiest = months.reduce((n, m) => Math.max(n, m.amount), 0)
  return out
}

/** The years that have any orders at all, earliest first — what the arrows can reach */
export function yearsWithOrders(orders: Order[]): number[] {
  const years = new Set<number>()
  for (const o of orders) {
    const y = Number(o.dropoffDate?.slice(0, 4))
    if (y) years.add(y)
  }
  return [...years].sort((a, b) => a - b)
}
