import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { requireAuth } from '@/lib/session'

// In-memory: 5 wrong PINs per 10 minutes per IP. Serverless may run several
// instances, so this slows guessing rather than stopping it outright.
const attempts = new Map<string, { count: number; resetAt: number }>()
const WINDOW = 10 * 60 * 1000
const MAX_TRIES = 5

function getIP(req: NextRequest): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0].trim()
    ?? req.headers.get('x-real-ip')
    ?? 'unknown'
}

function isRateLimited(ip: string): boolean {
  const now = Date.now()
  const entry = attempts.get(ip)
  if (!entry || entry.resetAt < now) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW })
    return false
  }
  if (entry.count >= MAX_TRIES) return true
  entry.count++
  return false
}

/** Same-length compare that doesn't leak the answer through how long it takes */
function samePin(given: string, real: string): boolean {
  const a = Buffer.from(given, 'utf8')
  const b = Buffer.from(real, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export async function POST(req: NextRequest) {
  // Staff sign-in first: the PIN is a second door, not the only one
  if (!(await requireAuth(req))) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  }

  const real = process.env.ADMIN_PIN ?? ''
  if (!real) {
    return NextResponse.json({ error: 'No admin PIN has been set yet.' }, { status: 503 })
  }

  const ip = getIP(req)
  if (isRateLimited(ip)) {
    return NextResponse.json({ error: 'Too many tries. Wait 10 minutes.' }, { status: 429 })
  }

  try {
    const body = await req.json()
    const pin = String(body.pin ?? '')

    // A moment's pause, so guessing stays slow even under the limit
    await new Promise(r => setTimeout(r, 400))

    if (!samePin(pin, real)) {
      return NextResponse.json({ error: 'Wrong PIN' }, { status: 401 })
    }

    attempts.delete(ip)
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }
}
