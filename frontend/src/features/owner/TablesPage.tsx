import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LayoutGrid, Pencil, Plus, QrCode, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { del, get, post, put, errorMessage } from '@/lib/api'
import type { Area, DiningTable, Staff } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Dialog, confirm } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/form'
import { Card, CardHeader, EmptyState, ErrorState, Skeleton } from '@/components/ui/misc'

export function TablesPage() {
  const qc = useQueryClient()
  const tables = useQuery({ queryKey: ['tables'], queryFn: () => get<DiningTable[]>('/api/tables') })
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => get<Area[]>('/api/areas') })
  const [edit, setEdit] = useState<DiningTable | 'new' | null>(null)
  const [bulk, setBulk] = useState(false)
  const [area, setArea] = useState<Area | 'new' | null>(null)
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => get<Staff[]>('/api/staff'), retry: false })
  const waiters = (staff.data ?? []).filter((u) => u.active && (u.role === 'WAITER' || u.role === 'MANAGER'))
  const waiterName = (id?: string) => waiters.find((w) => w.id === id)?.name
  const assign = useMutation({
    mutationFn: (p: { list: DiningTable[]; waiterId: string }) => Promise.all(p.list.map((t) => put(`/api/tables/${t.id}`, { label: t.label, seats: t.seats, areaId: t.areaId ?? null, sortOrder: t.sortOrder, waiterId: p.waiterId || null }))),
    onSuccess: () => { refresh(); toast.success('Section updated. Calls from these tables go to that waiter first.') },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['tables'] }); qc.invalidateQueries({ queryKey: ['floor'] }); qc.invalidateQueries({ queryKey: ['areas'] }) }

  if (tables.error) return <ErrorState error={tables.error} onRetry={() => tables.refetch()} />
  const groups = [...(areas.data ?? []), { id: '', name: 'No area', sortOrder: 999 }]
    .map((a) => ({ area: a, tables: (tables.data ?? []).filter((t) => (t.areaId ?? '') === a.id) }))
    .filter((g) => g.area.id || g.tables.length)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setEdit('new')}><Plus />Add table</Button>
        <Button onClick={() => setBulk(true)}><LayoutGrid />Add many</Button>
        <Button variant="ghost" onClick={() => setArea('new')}><Plus />Seating area</Button>
        <Button variant="ghost" onClick={() => window.open('/print-qr', '_blank')}><QrCode />Table QR cards</Button>
      </div>
      {!tables.data ? <Skeleton className="h-48 rounded-xl" /> : tables.data.length === 0 && !areas.data?.length ? (
        <Card><EmptyState icon={<LayoutGrid />} title="No tables yet" body="Add tables so waiters can take dine-in orders." action={<Button onClick={() => setBulk(true)}>Add tables</Button>} /></Card>
      ) : groups.map(({ area: a, tables: list }) => (
        <Card key={a.id || 'none'}>
          <CardHeader title={a.name} description={`${list.length} tables · ${list.reduce((s, t) => s + t.seats, 0)} seats`}
            action={<div className="flex items-center gap-2">
              {waiters.length > 0 && list.length > 0 && (
                <Select aria-label={`Waiter for ${a.name}`} className="h-8 w-44 text-xs" value={list.every((t) => t.waiterId === list[0].waiterId) ? list[0].waiterId ?? '' : '~'}
                  onChange={(e) => e.target.value !== '~' && assign.mutate({ list, waiterId: e.target.value })}>
                  <option value="~" disabled>Mixed sections</option>
                  <option value="">Section: anyone</option>
                  {waiters.map((w) => <option key={w.id} value={w.id}>Section: {w.name}</option>)}
                </Select>
              )}
              {a.id && <Button variant="ghost" size="sm" onClick={() => setArea(a)}><Pencil />Edit</Button>}
            </div>} />
          <div className="grid grid-cols-3 gap-2 px-5 pb-5 sm:grid-cols-5 lg:grid-cols-8">
            {list.length === 0 && <p className="col-span-full text-sm text-ink-3">No tables in this area.</p>}
            {list.map((t) => (
              <button key={t.id} onClick={() => setEdit(t)} className="flex h-20 flex-col items-center justify-center rounded-xl border border-line bg-subtle hover:border-brand">
                <span className="text-lg font-semibold">{t.label}</span>
                <span className="flex items-center gap-1 text-xs text-ink-3"><Users className="size-3" />{t.seats}</span>
                {waiterName(t.waiterId) && <span className="max-w-full truncate px-1 text-[10px] text-ink-2">{waiterName(t.waiterId)}</span>}
              </button>
            ))}
          </div>
        </Card>
      ))}
      {edit && <TableDialog table={edit === 'new' ? undefined : edit} areas={areas.data ?? []} waiters={waiters} onClose={() => setEdit(null)} onDone={refresh} />}
      {bulk && <BulkDialog areas={areas.data ?? []} onClose={() => setBulk(false)} onDone={refresh} />}
      {area && <AreaDialog area={area === 'new' ? undefined : area} onClose={() => setArea(null)} onDone={refresh} />}
    </div>
  )
}

function TableDialog({ table, areas, waiters, onClose, onDone }: { table?: DiningTable; areas: Area[]; waiters: Staff[]; onClose: () => void; onDone: () => void }) {
  const [waiterId, setWaiterId] = useState(table?.waiterId ?? '')
  const [label, setLabel] = useState(table?.label ?? '')
  const [seats, setSeats] = useState(String(table?.seats ?? 4))
  const [areaId, setAreaId] = useState(table?.areaId ?? areas[0]?.id ?? '')
  const save = useMutation({
    mutationFn: () => { const b = { label, seats: Number(seats), areaId: areaId || null, sortOrder: table?.sortOrder, waiterId: waiterId || null }; return table ? put(`/api/tables/${table.id}`, b) : post('/api/tables', b) },
    onSuccess: () => { onDone(); onClose() }, onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({ mutationFn: () => del(`/api/tables/${table!.id}`), onSuccess: () => { onDone(); onClose() }, onError: (e) => toast.error(errorMessage(e)) })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={table ? `Table ${table.label}` : 'New table'} size="sm"
      footer={<>
        {table && <Button variant="dangerOutline" className="mr-auto" loading={remove.isPending} onClick={async () => (await confirm({ title: `Remove table ${table.label}?`, body: 'Past orders keep it in their history.', confirmLabel: 'Remove', danger: true })) && remove.mutate()}><Trash2 />Remove</Button>}
        <Button variant="primary" disabled={!label.trim() || !(Number(seats) > 0)} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
      </>}>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Label">{(id) => <Input id={id} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={20} placeholder="T1" />}</Field>
        <Field label="Seats">{(id) => <Input id={id} inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} />}</Field>
        <Field label="Area" className="col-span-2">{(id) => <Select id={id} value={areaId} onChange={(e) => setAreaId(e.target.value)}><option value="">No area</option>{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}</Field>
        {waiters.length > 0 && <Field label="Waiter's section" className="col-span-2" hint="Calls from this table go to this waiter first, then to everyone if not answered in time.">{(id) => <Select id={id} value={waiterId} onChange={(e) => setWaiterId(e.target.value)}><option value="">Anyone</option>{waiters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>}</Field>}
      </div>
    </Dialog>
  )
}

function BulkDialog({ areas, onClose, onDone }: { areas: Area[]; onClose: () => void; onDone: () => void }) {
  const [prefix, setPrefix] = useState('T')
  const [count, setCount] = useState('10')
  const [seats, setSeats] = useState('4')
  const [areaId, setAreaId] = useState(areas[0]?.id ?? '')
  const save = useMutation({
    mutationFn: () => post<DiningTable[]>('/api/tables/bulk', { prefix, count: Number(count), seats: Number(seats), areaId: areaId || null }),
    onSuccess: (t) => { toast.success(`${t.length} tables added`); onDone(); onClose() }, onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Add many tables" description="Numbers already in use are skipped." size="sm"
      footer={<Button variant="primary" loading={save.isPending} disabled={!(Number(count) > 0)} onClick={() => save.mutate()}>Add {count} tables</Button>}>
      <div className="grid grid-cols-3 gap-4">
        <Field label="Prefix">{(id) => <Input id={id} value={prefix} onChange={(e) => setPrefix(e.target.value)} maxLength={6} />}</Field>
        <Field label="How many">{(id) => <Input id={id} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />}</Field>
        <Field label="Seats">{(id) => <Input id={id} inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} />}</Field>
        <Field label="Area" className="col-span-3">{(id) => <Select id={id} value={areaId} onChange={(e) => setAreaId(e.target.value)}><option value="">No area</option>{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}</Field>
      </div>
    </Dialog>
  )
}

function AreaDialog({ area, onClose, onDone }: { area?: Area; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(area?.name ?? '')
  const save = useMutation({
    mutationFn: () => (area ? put(`/api/areas/${area.id}`, { name, sortOrder: area.sortOrder }) : post('/api/areas', { name })),
    onSuccess: () => { onDone(); onClose() }, onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({ mutationFn: () => del(`/api/areas/${area!.id}`), onSuccess: () => { onDone(); onClose() }, onError: (e) => toast.error(errorMessage(e)) })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={area ? 'Edit area' : 'New seating area'} size="sm"
      footer={<>
        {area && <Button variant="dangerOutline" className="mr-auto" loading={remove.isPending} onClick={async () => (await confirm({ title: `Remove ${area.name}?`, body: 'Its tables stay, with no area.', confirmLabel: 'Remove', danger: true })) && remove.mutate()}>Remove</Button>}
        <Button variant="primary" disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
      </>}>
      <Field label="Name">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="Terrace" autoFocus />}</Field>
    </Dialog>
  )
}
