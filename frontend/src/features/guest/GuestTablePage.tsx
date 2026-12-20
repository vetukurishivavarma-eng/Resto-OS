import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellRing, HandHelping, ReceiptText, UtensilsCrossed } from 'lucide-react'
import { get, post, errorMessage } from '@/lib/api'
import { money } from '@/lib/format'
import type { CallReason, GuestTable, TableCall } from '@/lib/types'
import { cn } from '@/lib/utils'
import { FoodMark } from '@/components/ui/misc'
import { Logo } from '@/features/auth/Logo'
import { clock, useNow, waitedS } from '@/components/floor/FloorMap'

/** What a guest sees after scanning the QR on their table: the menu, and buttons that call a waiter to this table. No login. */
export function GuestTablePage() {
  const { token = '' } = useParams()
  const qc = useQueryClient()
  const now = useNow()
  const q = useQuery({ queryKey: ['guest', token], queryFn: () => get<GuestTable>(`/api/public/t/${token}`), refetchInterval: 4000, retry: 1 })
  const call = useMutation({
    mutationFn: (reason: CallReason) => post<TableCall>(`/api/public/t/${token}/call`, { reason }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['guest', token] }),
  })
  const [cat, setCat] = useState<string>()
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
                  {i.variants.length > 0 && <p className="num mt-0.5 text-xs text-ink-2">{i.variants.map((v) => `${v.name} ${money(v.price)}`).join(' · ')}</p>}
                </div>
                <span className="num shrink-0 font-semibold">{money(i.variants[0]?.price ?? i.price)}</span>
              </li>
            ))}
          </ul>
        </section>
        <p className="pt-4 pb-8 text-center text-xs text-ink-3">Ordering happens with your waiter. Tap “Ready to order” and someone will come over.</p>
      </div>
    </div>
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
