import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Hourglass, MessageCircle, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { post, errorMessage } from '@/lib/api'
import { minutesSince, time, today } from '@/lib/format'
import { useBookings, useCurrentOutlet, useFloor, whatsapp } from '@/lib/queries'
import type { Reservation, ReservationStatus } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Segmented, Select } from '@/components/ui/form'
import { Badge, Card, CardHeader, EmptyState, ErrorState, Skeleton } from '@/components/ui/misc'
import { useNow } from '@/components/floor/FloorMap'

const OPEN: ReservationStatus[] = ['WAITING', 'NOTIFIED']

/** Tonight's bookings and the walk-in waitlist. "Table ready" opens WhatsApp with the message typed in. */
export function BookingsPage() {
  const [date, setDate] = useState(today())
  const q = useBookings(date === today() ? undefined : date)
  const floor = useFloor()
  const outlet = useCurrentOutlet()
  const now = useNow()
  const qc = useQueryClient()
  const [adding, setAdding] = useState<Reservation['kind'] | null>(null)
  const [seating, setSeating] = useState<Reservation | null>(null)
  const status = useMutation({
    mutationFn: ({ id, status, tableId }: { id: string; status: ReservationStatus; tableId?: string }) => post<Reservation>(`/api/reservations/${id}/status`, { status, tableId }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['bookings'] }); setSeating(null) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const list = q.data ?? []
  const waitlist = list.filter((r) => r.kind === 'WAITLIST')
  const bookings = list.filter((r) => r.kind === 'BOOKING')
  const freeTables = useMemo(() => (floor.data ?? []).filter((t) => t.state === 'FREE'), [floor.data])
  const label = (id?: string) => floor.data?.find((t) => t.id === id)?.label

  const notify = (r: Reservation) => {
    const msg = r.kind === 'WAITLIST'
      ? `Hi ${r.name}, your table for ${r.partySize} at ${outlet?.name ?? 'our restaurant'} is ready. Please come to the host stand in the next 10 minutes.`
      : `Hi ${r.name}, this is ${outlet?.name ?? 'the restaurant'} confirming your table for ${r.partySize} at ${time(r.at)} today. See you soon!`
    window.open(whatsapp(msg, r.phone), '_blank', 'noopener')
    if (r.status === 'WAITING') status.mutate({ id: r.id, status: 'NOTIFIED' })
  }

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-ink-3">Front of house</p>
          <h1 className="text-2xl font-bold">Bookings &amp; waitlist</h1>
        </div>
        <div className="flex gap-2">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value || today())} className="w-40" aria-label="Date" />
          <Button onClick={() => setAdding('WAITLIST')}><Hourglass />Add walk-in</Button>
          <Button variant="primary" onClick={() => setAdding('BOOKING')}><Plus />New booking</Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><Hourglass className="size-4" />Waitlist <span className="num text-ink-3">{waitlist.filter((r) => OPEN.includes(r.status)).length}</span></span>}
            description="Walk-ins waiting for a table, oldest first." />
          {q.isLoading ? <Skeleton className="m-5 h-24" /> : waitlist.length === 0 ? <EmptyState className="py-10" title="Nobody waiting" body="Add walk-ins here when the floor is full. Message them the moment a table frees up." /> : (
            <ul className="stagger divide-y divide-line">
              {waitlist.map((r, n) => (
                <Row key={r.id} r={r} n={n + 1} sub={`Waiting ${minutesSince(r.createdAt, now)} min`} tableLabel={label(r.tableId)}
                  onNotify={() => notify(r)} onSeat={() => setSeating(r)} onStatus={(s) => status.mutate({ id: r.id, status: s })} notifyLabel="Table ready" />
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><CalendarClock className="size-4" />Bookings <span className="num text-ink-3">{bookings.length}</span></span>}
            description="Tables held for a time. Seat them, or mark a no-show after 15 minutes." />
          {q.isLoading ? <Skeleton className="m-5 h-24" /> : bookings.length === 0 ? <EmptyState className="py-10" title="No bookings for this day" /> : (
            <ul className="stagger divide-y divide-line">
              {bookings.map((r) => {
                const due = r.at ? Math.round((new Date(r.at).getTime() - now) / 60_000) : 0
                return (
                  <Row key={r.id} r={r} sub={`${time(r.at)}${OPEN.includes(r.status) ? (due >= 0 ? ` · in ${due < 60 ? `${due} min` : `${Math.floor(due / 60)}h ${due % 60}m`}` : ` · ${-due} min late`) : ''}`}
                    late={OPEN.includes(r.status) && due < -15} tableLabel={label(r.tableId)}
                    onNotify={() => notify(r)} onSeat={() => setSeating(r)} onStatus={(s) => status.mutate({ id: r.id, status: s })} notifyLabel="Confirm" />
                )
              })}
            </ul>
          )}
        </Card>
      </div>

      {adding && <AddDialog kind={adding} date={date} tables={floor.data ?? []} onClose={() => setAdding(null)} />}
      {seating && (
        <Dialog open onOpenChange={(o) => !o && setSeating(null)} title={`Seat ${seating.name} (${seating.partySize})`} size="sm">
          {freeTables.length === 0 ? <p className="text-sm text-ink-3">No free tables right now.</p> : (
            <div className="grid grid-cols-4 gap-2">
              {freeTables.map((t) => (
                <button key={t.id} onClick={() => status.mutate({ id: seating.id, status: 'SEATED', tableId: t.id })}
                  className={cn('flex h-16 flex-col items-center justify-center rounded-md border-2 font-bold', t.seats >= seating.partySize ? 'border-ink' : 'border-line text-ink-3')}>
                  {t.label}<span className="num text-[11px] font-normal">{t.seats} seats</span>
                </button>
              ))}
            </div>
          )}
        </Dialog>
      )}
    </div>
  )
}

function Row({ r, n, sub, late, tableLabel, onNotify, onSeat, onStatus, notifyLabel }: {
  r: Reservation; n?: number; sub: string; late?: boolean; tableLabel?: string; notifyLabel: string
  onNotify: () => void; onSeat: () => void; onStatus: (s: ReservationStatus) => void
}) {
  const open = OPEN.includes(r.status)
  return (
    <li className={cn('flex flex-wrap items-center gap-3 px-5 py-3', !open && 'opacity-55')}>
      {n != null && <span className="num flex size-8 items-center justify-center rounded-full bg-ink text-sm font-bold text-paper">{n}</span>}
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{r.name} <span className="num text-ink-3">· {r.partySize}</span>{tableLabel && <span className="num ml-2 text-xs">→ {tableLabel}</span>}</p>
        <p className={cn('text-xs', late ? 'font-semibold text-danger' : 'text-ink-3')}>{sub}{r.notes ? ` · ${r.notes}` : ''}</p>
      </div>
      {r.status === 'NOTIFIED' && <Badge tone="amber">Messaged</Badge>}
      {r.status === 'SEATED' && <Badge tone="green">Seated</Badge>}
      {r.status === 'NO_SHOW' && <Badge tone="red">No-show</Badge>}
      {r.status === 'CANCELLED' && <Badge>Cancelled</Badge>}
      {open && (
        <div className="flex gap-1.5">
          {r.phone && <Button size="sm" onClick={onNotify}><MessageCircle />{notifyLabel}</Button>}
          <Button size="sm" variant="primary" onClick={onSeat}>Seat</Button>
          <Select aria-label="More" className="h-8 w-24 text-xs" value="" onChange={(e) => e.target.value && onStatus(e.target.value as ReservationStatus)}>
            <option value="">More…</option>
            <option value="NO_SHOW">No-show</option>
            <option value="CANCELLED">Cancel</option>
          </Select>
        </div>
      )}
    </li>
  )
}

function AddDialog({ kind, date, tables, onClose }: { kind: Reservation['kind']; date: string; tables: { id: string; label: string }[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [k, setK] = useState(kind)
  const [f, setF] = useState({ name: '', phone: '', partySize: '2', time: '20:00', tableId: '', notes: '' })
  const save = useMutation({
    mutationFn: () => post('/api/reservations', {
      kind: k, name: f.name, phone: f.phone, partySize: Number(f.partySize) || 2, notes: f.notes, tableId: f.tableId || null,
      at: k === 'BOOKING' ? new Date(`${date}T${f.time}:00`).toISOString() : null,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['bookings'] }); toast.success(k === 'BOOKING' ? 'Booked' : 'Added to the waitlist'); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const set = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [key]: e.target.value })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={k === 'BOOKING' ? 'New booking' : 'Add walk-in to waitlist'} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.name.trim()} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (f.name.trim()) save.mutate() }}>
        <Segmented value={k} onChange={setK} options={[{ value: 'WAITLIST', label: 'Walk-in' }, { value: 'BOOKING', label: 'Booking' }]} />
        <Field label="Name">{(id) => <Input id={id} autoFocus value={f.name} onChange={set('name')} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone" optional hint="To message them on WhatsApp">{(id) => <Input id={id} inputMode="tel" value={f.phone} onChange={set('phone')} />}</Field>
          <Field label="Guests">{(id) => <Input id={id} inputMode="numeric" value={f.partySize} onChange={set('partySize')} />}</Field>
        </div>
        {k === 'BOOKING' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Time">{(id) => <Input id={id} type="time" value={f.time} onChange={set('time')} />}</Field>
            <Field label="Table" optional>{(id) => <Select id={id} value={f.tableId} onChange={set('tableId')}><option value="">Any</option>{tables.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</Select>}</Field>
          </div>
        )}
        <Field label="Note" optional>{(id) => <Input id={id} value={f.notes} onChange={set('notes')} placeholder="Birthday, high chair, window seat…" />}</Field>
      </form>
    </Dialog>
  )
}
