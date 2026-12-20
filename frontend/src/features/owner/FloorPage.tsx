import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Check, ExternalLink, Flame, Globe, HandPlatter, PackageOpen, QrCode, Trophy, Volume2, VolumeX } from 'lucide-react'
import { toast } from 'sonner'
import { post, errorMessage } from '@/lib/api'
import { money, time } from '@/lib/format'
import { useAreas, useBookings, useCalls, useFloor, useLeaderboard, useMenu, useOpenOrders } from '@/lib/queries'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import type { FloorTable, TableCall } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Card, ErrorState } from '@/components/ui/misc'
import { useLimits, FloorLegend, FloorMap, clock, reasonLabel, tableWait, useCallChime, useNow, waitLabel, waitedS } from '@/components/floor/FloorMap'

/** Owner's live view of the dining room: who is seated, who is waiting for a waiter, and how fast staff respond. */
export function FloorPage() {
  const floor = useFloor()
  const calls = useCalls()
  const areas = useAreas()
  const now = useNow()
  const limits = useLimits()
  const qc = useQueryClient()
  const [sound, setSound] = useState(true)
  const [selected, setSelected] = useState<string>()
  const [arrived, setArrived] = useState<Record<string, number>>({})
  useCallChime(calls.data, sound)
  const me = useAuth((s) => s.me)!
  const menu = useMenu()
  const bookings = useBookings()
  const leaders = useLeaderboard()
  const openOrders = useOpenOrders()
  const isDemo = me.username.startsWith('demo.')
  const rush = useMutation({
    mutationFn: () => post<{ seated: number; calls: number }>('/api/demo/rush'),
    onSuccess: (r) => { toast.success(`Rush started: ${r.seated} tables seated, ${r.calls} guests calling`); ['floor', 'calls', 'orders'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })) },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const arrive = useMutation({
    mutationFn: (t: FloorTable) => post<TableCall | null>(`/api/tables/${t.id}/arrive`),
    onSuccess: (c, t) => {
      setArrived((a) => ({ ...a, [t.id]: Date.now() }))
      if (c?.responseSeconds != null) toast.success(`Table ${t.label} answered in ${clock(c.responseSeconds)}`)
      qc.invalidateQueries({ queryKey: ['calls'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const all = calls.data ?? []
  const open = all.filter((c) => !c.arrivedAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const lateNow = open.filter((c) => waitedS(c, now) > limits.CALL).length
  const done = all.filter((c) => c.responseSeconds != null)
  const avg = done.length ? done.reduce((s, c) => s + c.responseSeconds!, 0) / done.length : null
  const onTime = done.length ? Math.round((done.filter((c) => c.responseSeconds! <= limits.CALL).length / done.length) * 100) : null
  const tables = floor.data ?? []
  const seated = tables.filter((t) => t.state !== 'FREE')
  const guests = seated.reduce((s, t) => s + (t.guests ?? 0), 0)
  const sel = tables.find((t) => t.id === selected)
  const lateTables = tables.map((t) => ({ t, w: tableWait(t, now, limits) })).filter((x) => x.w?.late).sort((a, b) => b.w!.seconds - a.w!.seconds)

  const low = (menu.data?.items ?? []).filter((i) => i.stockLeft != null && i.stockLeft <= i.lowStockAt).sort((a, b) => a.stockLeft! - b.stockLeft!)
  const soon = (bookings.data ?? []).filter((b) => b.kind === 'BOOKING' && (b.status === 'WAITING' || b.status === 'NOTIFIED') && b.at && new Date(b.at).getTime() - now < 3 * 3_600_000)
  const waitlist = (bookings.data ?? []).filter((b) => b.kind === 'WAITLIST' && (b.status === 'WAITING' || b.status === 'NOTIFIED'))
  const toConfirm = (openOrders.data ?? []).filter((o) => o.source !== 'STAFF' && o.items.some((i) => !i.cancelled && !i.sentToKitchen))

  if (floor.error) return <ErrorState error={floor.error} onRetry={() => floor.refetch()} />

  return (
    <div className="space-y-5">
      <div className="stagger grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile label="Waiting for a waiter" value={open.length} tone={open.length ? (lateNow ? 'danger' : 'accent') : undefined} sub={lateNow ? `${lateNow} over ${limits.CALL / 60} min` : open.length ? `within ${limits.CALL / 60} min` : 'nobody waiting'} />
        <Tile label="Tables kept waiting" value={lateTables.length} tone={lateTables.length ? 'danger' : undefined} sub={lateTables.length ? `longest ${Math.floor(lateTables[0].w!.seconds / 60)} min` : `${seated.length}/${tables.length} seated, all fine`} />
        <Tile label="Avg response today" value={avg == null ? '—' : clock(avg)} sub={`${done.length} call${done.length === 1 ? '' : 's'} answered`} />
        <Tile label={`Answered in ${limits.CALL / 60} min`} value={onTime == null ? '—' : `${onTime}%`} tone={onTime != null && onTime < 80 ? 'danger' : undefined} sub="target 100%" />
        <Tile label="Running bills" value={money(seated.reduce((s, t) => s + (t.total ?? 0), 0))} sub={`${seated.length} tables · ${guests} guests`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FloorLegend />
            {isDemo && <Button size="sm" variant="accent" loading={rush.isPending} onClick={() => rush.mutate()}><Flame />Start a dinner rush</Button>}
            <button onClick={() => setSound(!sound)} className="flex items-center gap-1.5 text-xs font-medium text-ink-2 hover:text-ink">
              {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}{sound ? 'Sound on' : 'Sound off'}
            </button>
          </div>
          {floor.isLoading || !areas.data ? <MapLoading /> : (
            <FloorMap limits={limits} tables={tables} areas={areas.data} calls={all} now={now} arrived={arrived} selected={selected}
              onTap={(t, call) => (call ? arrive.mutate(t) : setSelected(t.id === selected ? undefined : t.id))} />
          )}
          <p className="text-xs text-ink-3">Guests call from the QR code on their table. The waiter taps the middle of the table when they reach it; that stops the clock. Targets are set per outlet in Settings.</p>
        </div>

        <div className="space-y-4">
          {sel && (
            <Card className="rise-in p-4">
              <div className="flex items-baseline justify-between">
                <p className="text-2xl font-bold">Table {sel.label}</p>
                <span className="eyebrow text-ink-3">{sel.seats} seats</span>
              </div>
              {sel.state === 'FREE' ? <p className="mt-2 text-sm text-ink-3">Free right now.</p> : (
                <dl className="mt-3 space-y-1.5 text-sm">
                  <Row k="Order" v={`#${sel.orderNo}`} />
                  <Row k="Guests" v={String(sel.guests ?? '—')} />
                  <Row k="Seated for" v={sel.since ? `${Math.floor((now - new Date(sel.since).getTime()) / 60000)} min` : '—'} />
                  <Row k="Bill so far" v={money(sel.total)} />
                  {tableWait(sel, now, limits) && <Row k={waitLabel(tableWait(sel, now, limits)!.kind)} v={`${Math.floor(tableWait(sel, now, limits)!.seconds / 60)} min`} />}
                  {sel.readyTickets > 0 && <p className="flex items-center gap-1.5 pt-1 font-semibold text-ok"><HandPlatter className="size-4" />Food ready to serve</p>}
                </dl>
              )}
              <Link to="/waiter" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold underline decoration-accent decoration-2 underline-offset-4">Open waiter app <ExternalLink className="size-3" /></Link>
            </Card>
          )}

          {lateTables.length > 0 && (
            <Card className="rise-in overflow-hidden border-danger">
              <div className="bg-danger px-4 py-2.5 text-white"><span className="eyebrow">Kept waiting too long</span></div>
              <ul className="divide-y divide-dashed divide-line">
                {lateTables.map(({ t, w }) => (
                  <li key={t.id} className="flex items-center gap-3 bg-danger-50 px-4 py-2.5 text-sm">
                    <span className="num flex size-9 shrink-0 items-center justify-center rounded-sm bg-danger text-xs font-bold text-white">{t.label}</span>
                    <span className="min-w-0 flex-1"><span className="block font-medium">{waitLabel(w!.kind)}</span><span className="block text-xs text-ink-3">target {Math.round(w!.limit / 60)} min</span></span>
                    <span className="num text-xs font-bold text-danger">{Math.floor(w!.seconds / 60)} min</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {toConfirm.length > 0 && (
            <Card className="rise-in overflow-hidden border-accent">
              <div className="bg-accent px-4 py-2.5 text-ink"><span className="eyebrow">Guest orders to confirm</span></div>
              <ul className="divide-y divide-dashed divide-line">
                {toConfirm.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    {o.source === 'ONLINE' ? <Globe className="size-4 shrink-0" /> : <QrCode className="size-4 shrink-0" />}
                    <span className="min-w-0 flex-1"><span className="block font-medium">{o.source === 'ONLINE' ? `Online · ${o.customerName ?? ''}` : `Table ${o.tableLabel} ordered from QR`}</span>
                      <span className="block text-xs text-ink-3">{o.items.filter((i) => !i.sentToKitchen && !i.cancelled).length} items waiting · {money(o.total)}</span></span>
                    <Link to={o.source === 'ONLINE' ? '/pos' : `/waiter/table/${o.tableId}`} className="text-xs font-semibold underline decoration-accent decoration-2 underline-offset-4">Open</Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {(soon.length > 0 || waitlist.length > 0) && (
            <Card className="p-4">
              <Link to="/app/bookings" className="eyebrow flex items-center gap-1.5 text-ink-2"><CalendarClock className="size-3.5" />Coming up</Link>
              <ul className="mt-2 space-y-1.5 text-sm">
                {waitlist.length > 0 && <li className="font-semibold text-warn">{waitlist.length} walk-in{waitlist.length > 1 ? 's' : ''} on the waitlist ({waitlist.reduce((s, b) => s + b.partySize, 0)} guests)</li>}
                {soon.map((b) => (
                  <li key={b.id} className="flex justify-between gap-2"><span>{b.name} · {b.partySize}</span><span className="num text-ink-2">{time(b.at)}</span></li>
                ))}
              </ul>
            </Card>
          )}

          {low.length > 0 && (
            <Card className="p-4">
              <Link to="/app/menu" className="eyebrow flex items-center gap-1.5 text-danger"><PackageOpen className="size-3.5" />Running low</Link>
              <ul className="mt-2 space-y-1 text-sm">
                {low.map((i) => <li key={i.id} className="flex justify-between"><span>{i.name}</span><span className={cn('num font-semibold', i.stockLeft === 0 ? 'text-danger' : 'text-warn')}>{i.stockLeft === 0 ? 'sold out' : `${i.stockLeft} left`}</span></li>)}
              </ul>
            </Card>
          )}

          {(leaders.data?.length ?? 0) > 0 && (
            <Card className="p-4">
              <p className="eyebrow flex items-center gap-1.5 text-ink-2"><Trophy className="size-3.5 text-accent" />Fastest to the table · 7 days</p>
              <ol className="mt-2 space-y-1.5 text-sm">
                {leaders.data!.slice(0, 5).map((w, n) => (
                  <li key={w.userId} className="flex items-center gap-2">
                    <span className={cn('num flex size-6 items-center justify-center rounded-full text-xs font-bold', n === 0 ? 'bg-accent text-ink' : 'bg-ink/8')}>{n + 1}</span>
                    <span className="flex-1 truncate">{w.name}</span>
                    <span className="num text-xs text-ink-2">{clock(w.avgSeconds)} avg · {Math.round((w.onTime / w.calls) * 100)}% on time</span>
                  </li>
                ))}
              </ol>
            </Card>
          )}

          <Card>
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="eyebrow text-ink-2">Calls today</span>
              <span className="relative flex size-2"><span className="absolute inset-0 animate-ping rounded-full bg-ok opacity-60" /><span className="size-2 rounded-full bg-ok" /></span>
            </div>
            {all.length === 0 ? <p className="px-4 py-8 text-center text-sm text-ink-3">No calls yet today.</p> : (
              <ul className="max-h-[520px] divide-y divide-dashed divide-line overflow-y-auto">
                {[...open, ...all.filter((c) => c.arrivedAt)].slice(0, 40).map((c) => <CallRow key={c.id} c={c} now={now} limit={limits.CALL} />)}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}

function CallRow({ c, now, limit }: { c: TableCall; now: number; limit: number }) {
  const waiting = !c.arrivedAt
  const w = waiting ? waitedS(c, now) : c.responseSeconds ?? 0
  const late = w > limit
  return (
    <li className={cn('ticker-in flex items-center gap-3 px-4 py-2.5 text-sm', waiting && (late ? 'bg-danger-50' : 'bg-brand-50'))}>
      <span className={cn('num flex size-9 shrink-0 items-center justify-center rounded-sm text-xs font-bold', waiting ? (late ? 'bg-danger text-white' : 'bg-accent text-ink') : 'bg-ink/5 text-ink-2')}>{c.tableLabel}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{reasonLabel(c.reason)}</p>
        <p className="truncate text-xs text-ink-3">{waiting ? `called ${time(c.createdAt)}` : `${c.arrivedBy ?? 'Staff'} reached at ${time(c.arrivedAt!)}`}</p>
      </div>
      <span className={cn('num text-right text-xs font-bold', late ? 'text-danger' : waiting ? 'text-ink' : 'text-ok')}>
        {waiting ? (late ? `+${clock(w - limit)}` : clock(limit - w)) : <span className="inline-flex items-center gap-1">{!late && <Check className="size-3.5" />}{clock(w)}</span>}
      </span>
    </li>
  )
}

function Tile({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: 'accent' | 'danger' }) {
  return (
    <div className={cn('rounded-lg border px-4 py-3', tone === 'danger' ? 'border-danger bg-danger text-white' : tone === 'accent' ? 'border-accent bg-accent text-ink' : 'border-line bg-surface')}>
      <p className={cn('eyebrow', tone ? 'opacity-80' : 'text-ink-3')}>{label}</p>
      <p className="num mt-1.5 text-2xl leading-none font-bold">{value}</p>
      {sub && <p className={cn('mt-1 text-xs', tone ? 'opacity-80' : 'text-ink-3')}>{sub}</p>}
    </div>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><dt className="text-ink-3">{k}</dt><dd className="num font-medium">{v}</dd></div>
}

/** Loading: empty tables appear on the floor one by one, like a room being set. */
function MapLoading() {
  return (
    <div className="overflow-hidden rounded-lg border-2 border-ink/80 bg-[#E7E0D1]">
      <div className="h-8 bg-ink" />
      <div className="flex flex-wrap gap-4 p-5">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="drop-in flex size-24 items-center justify-center" style={{ animationDelay: `${i * 70}ms` }}>
            <div className="size-16 rounded-md border-2 border-dashed border-ink/20" style={{ animation: `breathe 1.6s ease-in-out ${i * 0.1}s infinite` }} />
          </div>
        ))}
      </div>
    </div>
  )
}
