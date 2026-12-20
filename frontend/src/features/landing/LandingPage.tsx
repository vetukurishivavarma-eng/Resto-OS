import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { ArrowRight, BellRing, CalendarClock, ChefHat, Globe, HeartHandshake, MessageCircle, QrCode, Radar, ReceiptText, Star, Timer, Trophy } from 'lucide-react'
import { toast } from 'sonner'
import { post, errorMessage } from '@/lib/api'
import { homeFor, useAuth } from '@/lib/auth'
import type { Area, FloorTable, TableCall, Tokens } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Logo } from '@/features/auth/Logo'
import { FloorMap, clock, type Limits } from '@/components/floor/FloorMap'

/** Edit here when pricing is decided. Monthly, per outlet, before GST. */
const PLANS = [
  { name: 'Counter', price: '₹999', for: 'Cafés, QSRs, cloud kitchens', items: ['POS billing with GST', 'Kitchen display with timers', 'Swiggy & Zomato orders in one place', 'Your own online ordering page', 'Day close on WhatsApp'] },
  { name: 'Floor', price: '₹1,999', for: 'Dine-in restaurants', featured: true, items: ['Everything in Counter', 'Live floor map + table QR', 'Guests order & pay from the table', 'Waiter sections & leaderboard', 'Bookings & waitlist'] },
  { name: 'Group', price: 'Let’s talk', for: '3+ outlets', items: ['Everything in Floor', 'All outlets on one dashboard', 'Regulars & loyalty across outlets', 'Onboarding at your restaurant', 'Priority support'] },
]

export function LandingPage() {
  const nav = useNavigate()
  const setTokens = useAuth((s) => s.setTokens)
  const [opening, setOpening] = useState(false)
  const tryDemo = async () => {
    setOpening(true)
    try {
      const t = await post<Tokens>('/api/auth/login', { username: 'demo.owner', password: 'demo1234' })
      setTokens(t)
      nav(homeFor(t.user.role))
    } catch (e) { toast.error(errorMessage(e)) } finally { setOpening(false) }
  }

  return (
    <div className="h-full overflow-y-auto bg-canvas">
      <header className="sticky top-0 z-30 border-b border-ink/10 bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="flex items-center gap-1 text-sm font-medium sm:gap-4">
            <a href="#how" className="hidden px-2 py-1 hover:underline sm:block">How it works</a>
            <a href="#pricing" className="hidden px-2 py-1 hover:underline sm:block">Pricing</a>
            <Link to="/login" className="px-2 py-1 hover:underline">Log in</Link>
            <Link to="/signup" className="rounded-md bg-ink px-3 py-2 text-paper hover:bg-brand-hover">Start free trial</Link>
          </nav>
        </div>
      </header>

      {/* hero */}
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pt-12 pb-16 lg:grid-cols-[1fr_1.15fr] lg:pt-20">
        <div className="rise-in">
          <p className="eyebrow text-ink-3">Restaurant POS for India</p>
          <h1 className="mt-4 text-[44px] leading-[1.02] font-extrabold tracking-tight sm:text-6xl">
            See every table<br />before a guest<br /><span className="relative inline-block">gets angry.<span className="absolute inset-x-0 bottom-1 -z-10 h-4 bg-accent/70" /></span>
          </h1>
          <p className="mt-6 max-w-md text-lg text-ink-2">
            Guests tap the QR on their table. The waiter has two minutes. You watch it happen live, along with the kitchen, the bills and your Swiggy and Zomato orders.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button onClick={tryDemo} disabled={opening} className="inline-flex h-12 items-center gap-2 rounded-lg bg-ink px-5 font-semibold text-paper hover:bg-brand-hover disabled:opacity-60">
              {opening ? 'Opening the demo…' : 'Walk into the demo restaurant'}<ArrowRight className="size-4" />
            </button>
            <a href="#demo" className="inline-flex h-12 items-center rounded-lg border-2 border-ink px-5 font-semibold hover:bg-ink hover:text-paper">Book a 20-min demo</a>
          </div>
          <p className="mt-4 text-sm text-ink-3">14-day free trial · no card · set up in an afternoon</p>
        </div>
        <LiveDemo />
      </section>

      {/* the loop */}
      <section id="how" className="border-y-2 border-ink bg-ink text-paper">
        <div className="mx-auto grid max-w-6xl gap-px bg-paper/10 sm:grid-cols-4">
          {([
            [QrCode, '1 · Guest taps', 'QR on the table: call a waiter, order from the menu, ask for the bill, pay by UPI.'],
            [BellRing, '2 · Floor lights up', 'The table rings on the map and on the waiter’s phone, with a 2-minute clock.'],
            [Radar, '3 · Waiter taps the table', 'That stops the clock. Too slow and the guests on the map start fuming.'],
            [Trophy, '4 · You see who’s fast', 'Response times, a waiter leaderboard, and which tables were kept waiting.'],
          ] as const).map(([Icon, t, d]) => (
            <div key={t} className="bg-ink p-6">
              <Icon className="size-6 text-accent" />
              <p className="mt-4 font-bold">{t}</p>
              <p className="mt-1.5 text-sm text-paper/65">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* features as a menu card */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="flex items-baseline justify-between border-b-2 border-ink pb-2">
          <h2 className="text-3xl font-extrabold">On the menu</h2>
          <span className="eyebrow text-ink-3">everything included in Floor</span>
        </div>
        <div className="mt-2 grid gap-x-12 md:grid-cols-2">
          {([
            [Radar, 'Live floor map', 'Every table, who’s waiting on what, and for how long. Red when it’s too long.'],
            [QrCode, 'Order & pay from the table', 'Guests order from the QR; the waiter confirms with one tap. UPI straight to you.'],
            [ChefHat, 'Kitchen display with dish timers', 'Each dish has a cooking time. Tickets turn red when they run over.'],
            [ReceiptText, 'Swiggy & Zomato in one place', 'Punch app orders into the same kitchen and see what you keep after commission.'],
            [Globe, 'Your own ordering page', 'Same menu, zero commission. Share the link on Instagram and Google.'],
            [CalendarClock, 'Bookings & waitlist', 'Message walk-ins on WhatsApp the moment their table is free.'],
            [Star, 'Reviews that go the right way', 'Happy guests are sent to Google. Unhappy ones reach only you.'],
            [HeartHandshake, 'Regulars & loyalty', 'Known by phone number. Points, every 5th visit free, birthday offers.'],
            [Timer, 'Portions board', 'Set 20 biryanis for tonight; it counts down and sells out by itself.'],
            [MessageCircle, 'Day close on WhatsApp', 'Sales, cash, UPI, apps and open bills, in one message to the partners.'],
          ] as const).map(([Icon, t, d]) => (
            <div key={t} className="flex gap-4 border-b border-dashed border-line-strong py-5">
              <Icon className="mt-0.5 size-5 shrink-0" />
              <div className="flex-1">
                <p className="flex items-baseline gap-2 font-bold">{t}<span className="flex-1 translate-y-[-3px] border-b-2 border-dotted border-ink/25" /></p>
                <p className="mt-1 text-sm text-ink-2">{d}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* pricing */}
      <section id="pricing" className="bg-surface py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="text-3xl font-extrabold">Pricing</h2>
          <p className="mt-2 text-ink-2">Per outlet, per month, plus GST. Every plan starts with 14 days free.</p>
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {PLANS.map((p) => (
              <div key={p.name} className={cn('relative flex flex-col rounded-md p-6', p.featured ? 'bg-ink text-paper' : 'border-2 border-ink bg-paper')}>
                {p.featured && <span className="eyebrow absolute -top-3 left-6 bg-accent px-2 py-1 text-ink">Best for dine-in</span>}
                <p className="eyebrow opacity-70">{p.for}</p>
                <p className="mt-2 text-2xl font-bold">{p.name}</p>
                <p className="num mt-4 text-4xl font-extrabold">{p.price}<span className="text-base font-medium opacity-60">{p.price.startsWith('₹') ? ' /mo' : ''}</span></p>
                <ul className="mt-6 flex-1 space-y-2 text-sm">
                  {p.items.map((i) => <li key={i} className="flex gap-2"><span className="text-accent">✓</span>{i}</li>)}
                </ul>
                <Link to={p.price.startsWith('₹') ? '/signup' : '#demo'} onClick={(e) => { if (!p.price.startsWith('₹')) { e.preventDefault(); document.getElementById('demo')?.scrollIntoView({ behavior: 'smooth' }) } }}
                  className={cn('mt-6 flex h-11 items-center justify-center rounded-lg font-semibold', p.featured ? 'bg-accent text-ink' : 'bg-ink text-paper')}>
                  {p.price.startsWith('₹') ? 'Start free trial' : 'Talk to us'}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      <DemoForm />

      <footer className="border-t-2 border-ink">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-ink-3">
          <Logo />
          <span>© {new Date().getFullYear()} RestoOS</span>
        </div>
      </footer>
    </div>
  )
}

function DemoForm() {
  const [f, setF] = useState({ name: '', restaurant: '', phone: '', city: '', outlets: '1', message: '' })
  const send = useMutation({ mutationFn: () => post('/api/public/demo-request', { ...f, outlets: Number(f.outlets) || 1 }) })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  const ok = f.name.trim() && f.restaurant.trim() && /^[+0-9 ]{10,16}$/.test(f.phone.trim())
  const input = 'h-12 w-full rounded-md border-2 border-ink/15 bg-paper px-3 focus:border-ink focus:outline-none'
  return (
    <section id="demo" className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-2">
      <div>
        <h2 className="text-4xl font-extrabold leading-tight">Book a demo.<br />We’ll come to your restaurant.</h2>
        <p className="mt-4 max-w-md text-ink-2">20 minutes on a weekday afternoon, between lunch and dinner. We set up your menu and tables while you watch, and print your table QR cards.</p>
      </div>
      {send.isSuccess ? (
        <div className="rise-in flex flex-col justify-center rounded-md bg-ink p-8 text-paper">
          <p className="text-2xl font-bold">Got it, {f.name.split(' ')[0]}.</p>
          <p className="mt-2 text-paper/70">We’ll call you on {f.phone} within a working day to fix a time.</p>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok) send.mutate() }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <input className={input} placeholder="Your name" value={f.name} onChange={set('name')} autoComplete="name" />
            <input className={input} placeholder="Restaurant" value={f.restaurant} onChange={set('restaurant')} autoComplete="organization" />
            <input className={input} placeholder="Phone (WhatsApp)" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" />
            <input className={input} placeholder="City" value={f.city} onChange={set('city')} />
          </div>
          <label className="flex items-center gap-3 text-sm">Outlets<input className={cn(input, 'w-24')} inputMode="numeric" value={f.outlets} onChange={set('outlets')} /></label>
          <textarea className={cn(input, 'h-24 py-2')} placeholder="Anything we should know? (optional)" value={f.message} onChange={set('message')} />
          {send.error && <p className="text-sm text-danger">{errorMessage(send.error)}</p>}
          <button disabled={!ok || send.isPending} className="h-12 w-full rounded-lg bg-accent font-bold text-ink disabled:opacity-50">{send.isPending ? 'Sending…' : 'Request a demo'}</button>
        </form>
      )}
    </section>
  )
}

// ---------- the live floor in the hero: a scripted shift on the real FloorMap ----------

const AREAS: Area[] = [{ id: 'in', name: 'Indoor', sortOrder: 0 }, { id: 'out', name: 'Terrace', sortOrder: 1 }]
const SIM_LIMITS: Limits = { CALL: 20, ORDER: 120, FOOD: 20 * 60, SERVE: 120, BILL: 300 }
const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString()

function startTables(): FloorTable[] {
  const t = (n: number, area: string, seats: number, extra: Partial<FloorTable> = {}): FloorTable =>
    ({ id: `t${n}`, label: `${area === 'in' ? 'T' : 'R'}${n > 6 ? n - 6 : n}`, seats, areaId: area, state: 'FREE', readyTickets: 0, ...extra })
  const seated = (guests: number, since: number, total: number, extra: Partial<FloorTable> = {}): Partial<FloorTable> =>
    ({ state: 'OCCUPIED', guests, since: ago(since), total, orderNo: 100 + Math.round(total / 37), ...extra })
  return [
    t(1, 'in', 2, seated(2, 1500, 640, { waitingFor: 'FOOD', waitingSince: ago(1560) })), // food 26 min: late
    t(2, 'in', 4, seated(3, 900, 1180, { state: 'READY_TO_SERVE', readyTickets: 1, waitingFor: 'SERVE', waitingSince: ago(40) })),
    t(3, 'in', 6),
    t(4, 'in', 4, seated(4, 2700, 2240, { state: 'BILL_REQUESTED', waitingFor: 'BILL', waitingSince: ago(90) })),
    t(5, 'in', 2, seated(2, 600, 520, { waitingFor: 'FOOD', waitingSince: ago(420) })),
    t(6, 'in', 6, seated(5, 1200, 3150)),
    t(7, 'out', 2),
    t(8, 'out', 4, seated(2, 300, 0)),
    t(9, 'out', 6, seated(6, 1800, 4380, { waitingFor: 'FOOD', waitingSince: ago(300) })),
    t(10, 'out', 4, seated(3, 200, 0)),
  ]
}

function LiveDemo() {
  const [now, setNow] = useState(Date.now)
  const [tables] = useState(startTables)
  const [calls, setCalls] = useState<TableCall[]>(() => [{ id: 'c0', tableId: 't8', tableLabel: 'R2', reason: 'ORDER', createdAt: ago(6) }])
  const [arrived, setArrived] = useState<Record<string, number>>({})
  const [ticker, setTicker] = useState<{ id: string; text: string; late: boolean }[]>([])
  const plan = useRef<Record<string, number>>({ c0: 14 }) // call id -> seconds until the waiter arrives

  const callsRef = useRef(calls)
  useEffect(() => {
    const i = window.setInterval(() => {
      const t = Date.now()
      const arrivals: TableCall[] = []
      let next = callsRef.current.map((c) => {
        if (c.arrivedAt) return c
        const waited = (t - new Date(c.createdAt).getTime()) / 1000
        if (waited < plan.current[c.id]) return c
        const done = { ...c, arrivedAt: new Date(t).toISOString(), responseSeconds: Math.round(waited) }
        arrivals.push(done)
        return done
      })
      next = next.filter((c) => !c.arrivedAt || t - new Date(c.arrivedAt).getTime() < 3000)
      const busy = new Set(next.map((c) => c.tableId))
      const candidates = tables.filter((x) => x.state !== 'FREE' && !busy.has(x.id))
      if (next.filter((c) => !c.arrivedAt).length < 2 && candidates.length && Math.random() < 0.3) {
        const tb = candidates[Math.floor(Math.random() * candidates.length)]
        const id = `c${t}`
        plan.current[id] = Math.random() < 0.3 ? 26 + Math.random() * 10 : 6 + Math.random() * 12 // ~1 in 3 is too slow
        next = [...next, { id, tableId: tb.id, tableLabel: tb.label, reason: (['ORDER', 'HELP', 'BILL'] as const)[Math.floor(Math.random() * 3)], createdAt: new Date(t).toISOString() }]
      }
      callsRef.current = next
      setCalls(next)
      setNow(t)
      if (arrivals.length) {
        setArrived((a) => ({ ...a, ...Object.fromEntries(arrivals.map((c) => [c.tableId, t])) }))
        setTicker((k) => [...arrivals.map((c) => ({ id: c.id, text: `${c.tableLabel} answered in ${clock(c.responseSeconds!)}`, late: c.responseSeconds! > SIM_LIMITS.CALL })), ...k].slice(0, 4))
      }
    }, 1000)
    return () => window.clearInterval(i)
  }, [tables])

  return (
    <div className="rise-in relative" style={{ animationDelay: '120ms' }}>
      <div className="overflow-hidden rounded-lg border-2 border-ink bg-paper shadow-[10px_10px_0_0_#1B1915]">
        <div className="flex items-center justify-between border-b-2 border-ink bg-ink px-4 py-2 text-paper">
          <span className="eyebrow flex items-center gap-2"><span className="relative flex size-2"><span className="absolute inset-0 animate-ping rounded-full bg-ok opacity-70" /><span className="size-2 rounded-full bg-ok" /></span>Live floor · Friday 8:40 pm</span>
          <span className="eyebrow text-accent">demo</span>
        </div>
        <div className="pointer-events-none origin-top-left p-2">
          <FloorMap tables={tables} areas={AREAS} calls={calls} now={now} onTap={() => {}} limits={SIM_LIMITS} arrived={arrived} />
        </div>
      </div>
      <ul className="absolute -bottom-6 left-4 flex flex-col gap-1.5">
        {ticker.slice(0, 2).map((k) => (
          <li key={k.id} className={cn('ticker-in rounded-sm px-2.5 py-1 text-xs font-semibold shadow-md', k.late ? 'bg-danger text-white' : 'bg-ok text-white')}>{k.text}{k.late ? ' · too slow' : ''}</li>
        ))}
      </ul>
    </div>
  )
}
