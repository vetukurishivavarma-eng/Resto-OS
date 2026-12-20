import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, MapPin, Phone, ShoppingBag } from 'lucide-react'
import { get, post, errorMessage } from '@/lib/api'
import { money } from '@/lib/format'
import type { MenuItem, Shop, Tracking } from '@/lib/types'
import { cn } from '@/lib/utils'
import { FoodMark } from '@/components/ui/misc'
import { Logo } from '@/features/auth/Logo'
import { Stepper, upiLink } from './GuestTablePage'

type Line = { key: string; item: MenuItem; variantId?: string; label: string; price: number; qty: number }

/** The restaurant's own ordering page: no Swiggy/Zomato commission. The counter confirms each order before the kitchen starts. */
export function OnlineOrderPage() {
  const { token = '' } = useParams()
  const nav = useNavigate()
  const q = useQuery({ queryKey: ['shop', token], queryFn: () => get<Shop>(`/api/public/o/${token}`), retry: 1, staleTime: 60_000 })
  const [cat, setCat] = useState<string>()
  const [cart, setCart] = useState<Line[]>([])
  const [checkout, setCheckout] = useState(false)
  const [f, setF] = useState({ type: 'TAKEAWAY' as 'TAKEAWAY' | 'DELIVERY', name: '', phone: '', address: '', notes: '' })
  const [rid] = useState(() => crypto.randomUUID())
  const d = q.data
  const items = useMemo(() => (d?.menu.items ?? []).filter((i) => i.available && (!cat || i.categoryId === cat)), [d, cat])
  const add = (item: MenuItem, variantId?: string, delta = 1) => setCart((c) => {
    const key = item.id + (variantId ?? '')
    const v = item.variants.find((x) => x.id === variantId)
    const found = c.find((l) => l.key === key)
    if (!found) return delta > 0 ? [...c, { key, item, variantId, label: item.name + (v ? ` (${v.name})` : ''), price: v?.price ?? item.price, qty: 1 }] : c
    return c.map((l) => (l.key === key ? { ...l, qty: Math.min(20, l.qty + delta) } : l)).filter((l) => l.qty > 0)
  })
  const qty = (key: string) => cart.find((l) => l.key === key)?.qty ?? 0
  const total = cart.reduce((s, l) => s + l.price * l.qty, 0)
  const count = cart.reduce((s, l) => s + l.qty, 0)
  const place = useMutation({
    mutationFn: () => post<Tracking>(`/api/public/o/${token}/order`, {
      ...f, clientRequestId: rid, items: cart.map((l) => ({ menuItemId: l.item.id, variantId: l.variantId, addOnIds: [], quantity: l.qty })),
    }),
    onSuccess: (t) => nav(`/o/${token}/order/${t.id}`, { replace: true }),
  })
  const phoneOk = /^[+0-9 ]{10,16}$/.test(f.phone.trim())
  const ready = f.name.trim() && phoneOk && (f.type === 'TAKEAWAY' || f.address.trim())

  if (q.error) return <Dead text="This ordering link isn't active." />
  if (!d) return <Spinner />

  return (
    <div className="h-full overflow-y-auto">
      <header className="bg-ink px-5 pt-7 pb-6 text-paper">
        <div className="mx-auto max-w-lg">
          <p className="eyebrow text-accent">Order direct · {d.outlet}</p>
          <h1 className="mt-1 text-3xl font-bold">{d.restaurant}</h1>
          {d.address && <p className="mt-2 flex items-center gap-1.5 text-sm text-paper/70"><MapPin className="size-3.5" />{d.address}</p>}
          <p className="mt-3 inline-block bg-accent px-2 py-0.5 text-xs font-bold text-ink">SAME MENU · NO APP MARKUP</p>
        </div>
      </header>
      {!d.open && <p className="bg-danger px-5 py-3 text-center text-sm font-semibold text-white">{d.closedReason}</p>}

      <div className="mx-auto max-w-lg p-4">
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
          {[{ id: undefined as string | undefined, name: 'All' }, ...d.menu.categories].map((k) => (
            <button key={k.id ?? 'all'} onClick={() => setCat(k.id)} className={cn('h-9 shrink-0 rounded-sm border px-3 text-sm font-medium', cat === k.id ? 'border-ink bg-ink text-paper' : 'border-line-strong bg-surface')}>{k.name}</button>
          ))}
        </div>
        <ul className="stagger divide-y divide-dashed divide-line-strong">
          {items.map((i) => (
            <li key={i.id} className="flex gap-3 py-3">
              {i.imageUrl ? <img src={i.imageUrl} alt="" className="size-16 shrink-0 rounded-md object-cover" /> : <FoodMark type={i.foodType} className="mt-1" />}
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-semibold">{i.imageUrl && <FoodMark type={i.foodType} />}{i.name}</p>
                {i.description && <p className="text-sm text-ink-3">{i.description}</p>}
                {i.variants.length > 0 && d.open && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {i.variants.map((v) => <Stepper key={v.id} label={`${v.name} ${money(v.price)}`} qty={qty(i.id + v.id)} onAdd={() => add(i, v.id)} onRemove={() => add(i, v.id, -1)} />)}
                  </div>
                )}
              </div>
              {i.variants.length === 0 && (
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className="num font-semibold">{money(i.price)}</span>
                  {d.open && <Stepper qty={qty(i.id)} onAdd={() => add(i)} onRemove={() => add(i, undefined, -1)} />}
                </div>
              )}
            </li>
          ))}
        </ul>
        <p className={cn('pt-6 text-center text-xs text-ink-3', count ? 'pb-28' : 'pb-8')}>Prices before GST. Powered by <span className="font-semibold text-ink-2">RestoOS</span></p>
      </div>

      {count > 0 && !checkout && (
        <div className="drop-in fixed inset-x-0 bottom-0 border-t-2 border-ink bg-paper p-3">
          <button onClick={() => setCheckout(true)} className="mx-auto flex h-14 w-full max-w-lg items-center justify-between rounded-lg bg-ink px-5 text-paper active:scale-[.98]">
            <span className="flex items-center gap-2 font-semibold"><ShoppingBag className="size-5" />{count} item{count > 1 ? 's' : ''} · Checkout</span>
            <span className="num font-bold text-accent">{money(total)}</span>
          </button>
        </div>
      )}

      {checkout && (
        <div className="fixed inset-0 z-40 flex items-end bg-ink/50" onClick={() => setCheckout(false)}>
          <div className="drop-in mx-auto max-h-[92%] w-full max-w-lg overflow-y-auto rounded-t-xl bg-paper p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-xl font-bold">Your order</h2>
            <ul className="mt-3 space-y-1 text-sm">
              {cart.map((l) => <li key={l.key} className="flex justify-between"><span>{l.qty}× {l.label}</span><span className="num">{money(l.price * l.qty)}</span></li>)}
            </ul>
            <p className="mt-2 flex justify-between border-t border-dashed border-line-strong pt-2 font-semibold"><span>Items</span><span className="num">{money(total)}</span></p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {(['TAKEAWAY', 'DELIVERY'] as const).map((t) => (
                <button key={t} onClick={() => setF({ ...f, type: t })} className={cn('h-11 rounded-md border-2 text-sm font-semibold', f.type === t ? 'border-ink bg-ink text-paper' : 'border-line-strong')}>
                  {t === 'TAKEAWAY' ? 'Pickup' : 'Delivery'}
                </button>
              ))}
            </div>
            <div className="mt-3 space-y-2">
              <input className="h-11 w-full rounded-md border border-line-strong bg-surface px-3" placeholder="Your name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" />
              <input className="h-11 w-full rounded-md border border-line-strong bg-surface px-3" placeholder="Phone number" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} autoComplete="tel" />
              {f.type === 'DELIVERY' && <textarea className="w-full rounded-md border border-line-strong bg-surface p-3" rows={2} placeholder="Delivery address" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} autoComplete="street-address" />}
              <input className="h-11 w-full rounded-md border border-line-strong bg-surface px-3" placeholder="Note for the kitchen (optional)" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
            </div>
            {place.error && <p className="mt-3 text-sm text-danger">{errorMessage(place.error)}</p>}
            <button disabled={!ready || place.isPending} onClick={() => place.mutate()} className="mt-4 h-14 w-full rounded-lg bg-accent text-lg font-bold text-ink disabled:opacity-50">
              {place.isPending ? 'Placing…' : 'Place order'}
            </button>
            <p className="mt-2 text-center text-xs text-ink-3">Pay at pickup, on delivery, or by UPI once the restaurant confirms. Final bill includes GST.</p>
          </div>
        </div>
      )}
    </div>
  )
}

const STEPS = [['RECEIVED', 'Order received'], ['CONFIRMED', 'Confirmed, cooking'], ['READY', 'Ready'], ['COMPLETED', 'Done']] as const

export function OnlineTrackPage() {
  const { token = '', id = '' } = useParams()
  const q = useQuery({ queryKey: ['track', id], queryFn: () => get<Tracking>(`/api/public/o/${token}/order/${id}`), refetchInterval: 5000, retry: 1 })
  const t = q.data
  if (q.error) return <Dead text="We couldn't find this order." />
  if (!t) return <Spinner />
  const status = t.status === 'PREPARING' ? 'CONFIRMED' : t.status
  const at = STEPS.findIndex(([s]) => s === status)
  const cancelled = t.status === 'CANCELLED'
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-lg p-5">
        <p className="eyebrow text-ink-3">{t.restaurant}</p>
        <h1 className="mt-1 text-3xl font-bold">Order <span className="num">#{t.orderNo}</span></h1>
        {cancelled ? <p className="mt-6 rounded-md bg-danger-50 p-4 font-semibold text-danger">This order was cancelled by the restaurant. Please call them for details.</p> : (
          <ol className="mt-6 space-y-0">
            {STEPS.map(([s, label], n) => {
              const done = n <= at, now = n === at
              return (
                <li key={s} className="flex gap-4">
                  <div className="flex flex-col items-center">
                    <span className={cn('flex size-8 items-center justify-center rounded-full border-2', done ? 'border-ink bg-ink text-paper' : 'border-line-strong', now && 'ring-4 ring-accent/40')}>{done ? <Check className="size-4" /> : n + 1}</span>
                    {n < STEPS.length - 1 && <span className={cn('h-8 w-0.5', n < at ? 'bg-ink' : 'bg-line-strong')} />}
                  </div>
                  <p className={cn('pt-1 font-semibold', !done && 'text-ink-3')}>{s === 'READY' ? (t.type === 'DELIVERY' ? 'Packed, on its way soon' : 'Ready for pickup') : label}</p>
                </li>
              )
            })}
          </ol>
        )}
        <div className="mt-6 flex items-baseline justify-between border-t-2 border-ink pt-3">
          <span className="font-semibold">Total (with GST)</span><span className="num text-2xl font-bold">{money(t.total)}</span>
        </div>
        {t.upiId && at >= 1 && !cancelled && status !== 'COMPLETED' && (
          <a href={upiLink(t.upiId, t.restaurant, t.total, `Order #${t.orderNo}`)} className="mt-4 flex h-12 items-center justify-center rounded-lg bg-accent font-semibold text-ink">Pay {money(t.total)} by UPI</a>
        )}
        {at === 0 && !cancelled && <p className="mt-4 flex items-center gap-2 text-sm text-ink-2"><Phone className="size-4" />The restaurant will confirm in a few minutes. Keep this page open.</p>}
      </div>
    </div>
  )
}

function Spinner() {
  return <div className="flex h-full items-center justify-center"><div className="size-10 animate-spin rounded-full border-4 border-ink/10 border-t-accent" /></div>
}

function Dead({ text }: { text: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <Logo />
      <p className="text-lg font-semibold">{text}</p>
      <p className="text-sm text-ink-3">Please contact the restaurant.</p>
    </div>
  )
}
