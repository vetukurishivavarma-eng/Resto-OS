import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { can, useAuth } from '@/lib/auth'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellRing, HandHelping, Minus, Plus, ReceiptText, Star, UtensilsCrossed } from 'lucide-react'
import { get, post, errorMessage } from '@/lib/api'
import { money } from '@/lib/format'
import type { CallReason, GuestTable, MenuItem, TableCall } from '@/lib/types'
import { cn } from '@/lib/utils'
import { FoodMark } from '@/components/ui/misc'
import { Logo } from '@/features/auth/Logo'
import { clock, useNow, waitedS } from '@/components/floor/FloorMap'

type CartLine = { key: string; item: MenuItem; variantId?: string; label: string; price: number; qty: number }

/** UPI intent link: opens the guest's own UPI app with the amount filled in. Nothing passes through us. */
export function upiLink(upiId: string, payee: string, amount: number, note: string) {
  return `upi://pay?${new URLSearchParams({ pa: upiId, pn: payee, am: amount.toFixed(2), cu: 'INR', tn: note }).toString()}`
}

/** What a guest sees after scanning the QR on their table: the menu (orderable), the running bill, UPI pay, and buttons that call a waiter. No login. */
export function GuestTablePage() {
  const { token = '' } = useParams()
  const staff = useAuth((s) => (s.accessToken && s.me && can(s.me, 'ORDER_TAKE') ? s.me : null))
  if (staff) return <StaffArrive token={token} />
  return <GuestView token={token} />
}

/**
 * A logged-in waiter who scans the table's QR (or taps an NFC sticker with the same link) has reached the table:
 * the call clock stops, the phone buzzes, and the table opens. Proof of presence without NFC hardware.
 */
function StaffArrive({ token }: { token: string }) {
  const setOutlet = useAuth((s) => s.setOutlet)
  const sent = useRef(false)
  const scan = useMutation({
    mutationFn: () => post<{ tableId: string; table: string; outletId: string; call?: TableCall }>(`/api/tables/scan/${token}`),
    onSuccess: (r) => { setOutlet(r.outletId); navigator.vibrate?.([40, 60, 40]) },
  })
  useEffect(() => { if (!sent.current) { sent.current = true; scan.mutate() } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const r = scan.data
  return (
    <div className={cn('flex h-full flex-col items-center justify-center gap-5 p-8 text-center transition-colors', r ? 'bg-ok text-white' : 'bg-ink text-paper')}>
      {scan.isPending && <div className="size-12 animate-spin rounded-full border-4 border-white/20 border-t-accent" />}
      {scan.error && <><p className="text-xl font-bold">Couldn't check in</p><p className="text-sm opacity-80">{errorMessage(scan.error)}</p></>}
      {r && (
        <>
          <span className="pop flex size-24 items-center justify-center rounded-full bg-white/15 text-3xl font-extrabold num">{r.table}</span>
          <p className="text-2xl font-bold">You're at table {r.table}</p>
          <p className="text-sm opacity-85">{r.call?.responseSeconds != null ? `Call answered in ${clock(r.call.responseSeconds)}` : 'No one was calling. Checked in.'}</p>
          <Link to={`/waiter/table/${r.tableId}`} className="mt-2 inline-flex h-12 items-center rounded-lg bg-white px-6 font-semibold text-ok">Open the table</Link>
          <Link to="/waiter" className="text-sm underline underline-offset-4 opacity-85">Back to the floor</Link>
        </>
      )}
    </div>
  )
}

function GuestView({ token }: { token: string }) {
  const qc = useQueryClient()
  const now = useNow()
  const q = useQuery({ queryKey: ['guest', token], queryFn: () => get<GuestTable>(`/api/public/t/${token}`), refetchInterval: 4000, retry: 1 })
  const call = useMutation({
    mutationFn: (reason: CallReason) => post<TableCall>(`/api/public/t/${token}/call`, { reason }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['guest', token] }),
  })
  const [cat, setCat] = useState<string>()
  const [cart, setCart] = useState<CartLine[]>([])
  const [rid, setRid] = useState(() => crypto.randomUUID())
  const order = useMutation({
    mutationFn: () => post<GuestTable>(`/api/public/t/${token}/order`, {
      clientRequestId: rid, items: cart.map((l) => ({ menuItemId: l.item.id, variantId: l.variantId, addOnIds: [], quantity: l.qty })),
    }),
    onSuccess: (g) => { qc.setQueryData(['guest', token], g); setCart([]); setRid(crypto.randomUUID()) },
  })
  const add = (item: MenuItem, variantId?: string, delta = 1) => setCart((c) => {
    const key = item.id + (variantId ?? '')
    const v = item.variants.find((x) => x.id === variantId)
    const found = c.find((l) => l.key === key)
    if (!found) return delta > 0 ? [...c, { key, item, variantId, label: item.name + (v ? ` (${v.name})` : ''), price: v?.price ?? item.price, qty: 1 }] : c
    return c.map((l) => (l.key === key ? { ...l, qty: Math.min(20, l.qty + delta) } : l)).filter((l) => l.qty > 0)
  })
  const qtyOf = (key: string) => cart.find((l) => l.key === key)?.qty ?? 0
  const cartTotal = cart.reduce((s, l) => s + l.price * l.qty, 0)
  const cartCount = cart.reduce((s, l) => s + l.qty, 0)
  const d = q.data
  const items = useMemo(() => (d?.menu.items ?? []).filter((i) => i.available && (!cat || i.categoryId === cat)), [d, cat])

  if (q.error) return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <Logo />
      <p className="text-lg font-semibold">This table link doesn't work.</p>
      <p className="text-sm text-ink-3">Please ask a staff member for help.</p>
    </div>
  )
  if (!d) return <div className="flex h-full items-center justify-center"><div className="size-10 rounded-full border-4 border-ink/10 border-t-accent animate-spin" /></div>

  const c = d.call
  const waiting = c && !c.arrivedAt
  const w = c ? waitedS(c, now) : 0
  const limit = d.callLimitSeconds

  return (
    <div className="h-full overflow-y-auto">
      <header className="bg-ink px-5 pt-6 pb-5 text-paper">
        <p className="eyebrow text-accent">{d.outlet}</p>
        <h1 className="mt-1 text-2xl font-bold">{d.restaurant}</h1>
        <p className="num mt-3 inline-block bg-paper px-2 py-0.5 text-sm font-bold text-ink">TABLE {d.table}</p>
      </header>

      <div className="mx-auto max-w-lg space-y-5 p-4">
        {c && (
          <div className={cn('rise-in flex items-center gap-4 rounded-lg p-4', c.arrivedAt ? 'bg-ok text-white' : w > limit ? 'bg-danger-50 text-danger' : 'bg-brand-50 text-ink')}>
            {waiting ? <Countdown left={Math.max(0, limit - w)} total={limit} late={w > limit} /> : <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-white/20"><BellRing className="size-6" /></span>}
            <div>
              <p className="text-lg font-bold">{c.arrivedAt ? 'Your waiter is here' : w > limit ? 'Sorry for the wait' : 'A waiter is on the way'}</p>
              <p className="text-sm opacity-80">{c.arrivedAt ? 'Thanks for waiting.' : w > limit ? "We've told the manager. Someone will be with you right away." : `We've let the floor know. Waiting ${clock(w)}.`}</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          {([['ORDER', 'Ready to order', UtensilsCrossed], ['BILL', 'Get the bill', ReceiptText], ['HELP', 'Need help', HandHelping]] as const).map(([r, label, Icon]) => (
            <button key={r} disabled={!!waiting || call.isPending} onClick={() => call.mutate(r)}
              className={cn('flex h-24 flex-col items-center justify-center gap-2 rounded-lg border-2 text-sm font-semibold transition-transform active:scale-95 disabled:opacity-40',
                r === 'ORDER' ? 'border-ink bg-ink text-paper' : 'border-ink/80 bg-surface text-ink')}>
              <Icon className="size-6" />{label}
            </button>
          ))}
        </div>
        {call.error && <p className="text-sm text-danger">{errorMessage(call.error)}</p>}

        {d.order && <RunningBill d={d} />}
        {d.feedbackOrderId && !d.order && <Feedback token={token} />}

        <section>
          <div className="mb-3 flex items-baseline justify-between border-b-2 border-ink pb-1.5">
            <h2 className="text-xl font-bold">Menu</h2>
            <span className="eyebrow text-ink-3">Prices + GST</span>
          </div>
          <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
            {[{ id: undefined as string | undefined, name: 'All' }, ...d.menu.categories].map((k) => (
              <button key={k.id ?? 'all'} onClick={() => setCat(k.id)} className={cn('h-9 shrink-0 rounded-sm border px-3 text-sm font-medium', cat === k.id ? 'border-ink bg-ink text-paper' : 'border-line-strong bg-surface')}>{k.name}</button>
            ))}
          </div>
          <ul className="stagger divide-y divide-dashed divide-line-strong">
            {items.map((i) => (
              <li key={i.id} className="flex gap-3 py-3">
                <FoodMark type={i.foodType} className="mt-1" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{i.name}</p>
                  {i.description && <p className="text-sm text-ink-3">{i.description}</p>}
                  {i.stockLeft != null && i.stockLeft <= i.lowStockAt && <p className="eyebrow mt-1 text-danger">Only {i.stockLeft} left</p>}
                  {i.variants.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {i.variants.map((v) => <Stepper key={v.id} label={`${v.name} ${money(v.price)}`} qty={qtyOf(i.id + v.id)} onAdd={() => add(i, v.id)} onRemove={() => add(i, v.id, -1)} />)}
                    </div>
                  )}
                </div>
                {i.variants.length === 0 && (
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <span className="num font-semibold">{money(i.price)}</span>
                    <Stepper qty={qtyOf(i.id)} onAdd={() => add(i)} onRemove={() => add(i, undefined, -1)} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
        <p className={cn('pt-4 text-center text-xs text-ink-3', cartCount > 0 ? 'pb-32' : 'pb-8')}>Add dishes and send them. Your waiter confirms the order at your table before the kitchen starts.</p>
      </div>

      {cartCount > 0 && (
        <div className="drop-in fixed inset-x-0 bottom-0 border-t-2 border-ink bg-paper p-3 shadow-[0_-8px_24px_rgba(0,0,0,.12)]">
          <div className="mx-auto max-w-lg">
            <p className="mb-2 truncate text-xs text-ink-2">{cart.map((l) => `${l.qty}× ${l.label}`).join(', ')}</p>
            <button disabled={order.isPending} onClick={() => order.mutate()}
              className="flex h-14 w-full items-center justify-between rounded-lg bg-ink px-5 text-paper transition-transform active:scale-[.98] disabled:opacity-60">
              <span className="font-semibold">{order.isPending ? 'Sending…' : `Send ${cartCount} item${cartCount > 1 ? 's' : ''} to your waiter`}</span>
              <span className="num font-bold text-accent">{money(cartTotal)}</span>
            </button>
            {order.error && <p className="mt-2 text-sm text-danger">{errorMessage(order.error)}</p>}
          </div>
        </div>
      )}
    </div>
  )
}

export function Stepper({ qty, onAdd, onRemove, label }: { qty: number; onAdd: () => void; onRemove: () => void; label?: string }) {
  if (qty === 0) return (
    <button onClick={onAdd} className="inline-flex h-9 items-center gap-1.5 rounded-sm border-2 border-ink px-3 text-sm font-semibold active:scale-95">
      <Plus className="size-4" />{label ?? 'Add'}
    </button>
  )
  return (
    <span className="inline-flex h-9 items-center rounded-sm bg-ink text-paper">
      <button aria-label="One less" onClick={onRemove} className="flex h-9 w-9 items-center justify-center"><Minus className="size-4" /></button>
      <span className="num min-w-6 text-center text-sm font-bold">{qty}</span>
      <button aria-label="One more" onClick={onAdd} className="flex h-9 w-9 items-center justify-center"><Plus className="size-4" /></button>
      {label && <span className="pr-3 text-xs">{label}</span>}
    </span>
  )
}

function RunningBill({ d }: { d: GuestTable }) {
  const o = d.order!
  return (
    <section className="rise-in rounded-md border-t-4 border-dashed border-ink bg-surface p-4 shadow-card">
      <div className="flex items-baseline justify-between">
        <h2 className="font-bold">Your order <span className="num text-ink-3">#{o.orderNo}</span></h2>
        {o.waitingToConfirm && <span className="eyebrow text-warn">Waiter will confirm</span>}
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {o.items.map((l, n) => (
          <li key={n} className="flex justify-between gap-3">
            <span className={cn(!l.sent && 'text-ink-3')}>{l.quantity}× {l.name}{!l.sent && ' · not confirmed yet'}</span>
            <span className="num">{money(l.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-baseline justify-between border-t border-dashed border-line-strong pt-2">
        <span className="font-semibold">Total so far</span><span className="num text-lg font-bold">{money(o.total)}</span>
      </div>
      {d.upiId && o.balance > 0 && !o.waitingToConfirm && (
        <a href={upiLink(d.upiId, d.restaurant, o.balance, `Table ${d.table} bill #${o.orderNo}`)}
          className="mt-3 flex h-12 items-center justify-center gap-2 rounded-lg bg-accent font-semibold text-ink active:scale-[.98]">
          Pay {money(o.balance)} by UPI
        </a>
      )}
      {d.upiId && o.balance > 0 && <p className="mt-2 text-center text-xs text-ink-3">After paying, show the confirmation to your waiter.</p>}
    </section>
  )
}

function Feedback({ token }: { token: string }) {
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const send = useMutation({ mutationFn: () => post<{ googleReviewUrl?: string }>(`/api/public/t/${token}/feedback`, { rating, comment }) })
  if (send.data) return (
    <section className="rise-in rounded-md bg-ink p-5 text-center text-paper">
      <p className="text-lg font-bold">Thank you!</p>
      {send.data.googleReviewUrl ? (
        <>
          <p className="mt-1 text-sm text-paper/70">Would you share that on Google? It helps a small restaurant a lot.</p>
          <a href={send.data.googleReviewUrl} target="_blank" rel="noreferrer" className="mt-4 inline-flex h-11 items-center rounded-lg bg-accent px-5 font-semibold text-ink">Post a Google review</a>
        </>
      ) : <p className="mt-1 text-sm text-paper/70">{rating <= 3 ? 'Sorry we let you down. The owner reads every one of these.' : 'See you again soon.'}</p>}
    </section>
  )
  return (
    <section className="rise-in rounded-md border-2 border-ink bg-surface p-4">
      <p className="font-bold">How was your meal?</p>
      <div className="mt-3 flex gap-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setRating(n)} className="transition-transform active:scale-90">
            <Star className={cn('size-9', n <= rating ? 'fill-accent text-accent' : 'text-ink/20')} />
          </button>
        ))}
      </div>
      {rating > 0 && (
        <>
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={600} rows={2}
            placeholder={rating <= 3 ? 'What went wrong? Only the owner sees this.' : 'Anything you loved? (optional)'}
            className="mt-3 w-full rounded-sm border border-line-strong bg-paper p-2 text-sm focus:outline-2 focus:outline-accent" />
          <button disabled={send.isPending} onClick={() => send.mutate()} className="mt-2 h-11 w-full rounded-lg bg-ink font-semibold text-paper disabled:opacity-60">Send</button>
          {send.error && <p className="mt-2 text-sm text-danger">{errorMessage(send.error)}</p>}
        </>
      )}
    </section>
  )
}

function Countdown({ left, total, late }: { left: number; total: number; late: boolean }) {
  const r = 24, len = 2 * Math.PI * r
  return (
    <span className="relative flex size-14 shrink-0 items-center justify-center">
      <svg viewBox="0 0 56 56" className="absolute inset-0 -rotate-90">
        <circle cx={28} cy={28} r={r} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth={5} />
        <circle cx={28} cy={28} r={r} fill="none" stroke={late ? '#B3261E' : '#E2A11B'} strokeWidth={5} strokeLinecap="round"
          strokeDasharray={len} strokeDashoffset={len * (1 - left / total)} style={{ transition: 'stroke-dashoffset 1s linear' }} />
      </svg>
      <span className="num text-xs font-bold">{late ? '!' : clock(left)}</span>
    </span>
  )
}
