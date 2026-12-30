// How much work each tailor has done, for Settings → Work by tailor
import type { Order } from './types'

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
}

/**
 * Work by tailor over a period, counted by drop-off date.
 * `from`/`to` are YYYY-MM-DD and inclusive; empty means no limit on that end.
 *
 * An order shared by two tailors counts as one order for each of them, and its
 * money is split evenly between them, so the amounts still add up to what the
 * shop took in rather than counting a shared order twice.
 */
export function workByTailor(orders: Order[], from = '', to = ''): WorkSummary {
  const inRange = (d: string) => !!d && (!from || d >= from) && (!to || d <= to)

  const byName = new Map<string, TailorRow>()
  const summary: WorkSummary = { rows: [], orders: 0, amount: 0, noPrice: 0, unassigned: 0 }

  for (const o of orders) {
    if (!inRange(o.dropoffDate)) continue
    const names = o.tailors ?? []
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
