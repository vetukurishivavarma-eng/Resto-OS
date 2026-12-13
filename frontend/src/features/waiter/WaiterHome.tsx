import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BellRing, HandPlatter, Receipt, Users } from 'lucide-react'
import { get } from '@/lib/api'
import { minutesSince, money } from '@/lib/format'
import { useFloor } from '@/lib/queries'
import type { Area, FloorTable, TableState } from '@/lib/types'
import { cn } from '@/lib/utils'
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/misc'
import { OfflineBanner, OutletPicker, StaffBar } from '@/components/Shell'

const STYLE: Record<TableState, { tile: string; label: string }> = {
  FREE: { tile: 'border-line bg-surface text-ink', label: 'Free' },
  OCCUPIED: { tile: 'border-brand/30 bg-brand-50 text-brand-700', label: 'Occupied' },
  READY_TO_SERVE: { tile: 'border-warn bg-warn-50 text-warn ring-2 ring-warn/40', label: 'Food ready' },
  BILL_REQUESTED: { tile: 'border-info/40 bg-info-50 text-info', label: 'Bill asked' },
}

export function WaiterHome() {
  const floor = useFloor()
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => get<Area[]>('/api/areas'), staleTime: 5 * 60_000 })
  const [area, setArea] = useState('all')
  const [filter, setFilter] = useState<'all' | 'busy'>('all')

  const tables = useMemo(() => (floor.data ?? []).filter((t) => area === 'all' || t.areaId === area).filter((t) => filter === 'all' || t.state !== 'FREE'), [floor.data, area, filter])
  const attention = (floor.data ?? []).filter((t) => t.state === 'READY_TO_SERVE' || t.state === 'BILL_REQUESTED')

  return (
    <div className="flex h-full flex-col">
      <StaffBar title={<><span>Tables</span><OutletPicker className="w-auto max-w-40" /></>} />
      <OfflineBanner />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-4 p-4">
          {attention.length > 0 && (
            <div className="space-y-2">
              {attention.map((t) => (
                <Link key={t.id} to={`/waiter/table/${t.id}`} className={cn('flex items-center gap-3 rounded-xl border px-4 py-3', t.state === 'READY_TO_SERVE' ? 'border-warn/40 bg-warn-50 text-warn' : 'border-info/30 bg-info-50 text-info')}>
                  {t.state === 'READY_TO_SERVE' ? <HandPlatter className="size-5" /> : <Receipt className="size-5" />}
                  <span className="flex-1 text-[15px] font-semibold">Table {t.label}: {t.state === 'READY_TO_SERVE' ? 'food is ready to serve' : 'bill requested'}</span>
                  <span className="text-sm">Open</span>
                </Link>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {[{ id: 'all', name: 'All areas' }, ...(areas.data ?? [])].map((a) => (
              <button key={a.id} onClick={() => setArea(a.id)} className={cn('h-10 rounded-full border px-4 text-sm font-medium', area === a.id ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-2')}>{a.name}</button>
            ))}
            <button onClick={() => setFilter(filter === 'all' ? 'busy' : 'all')} className={cn('ml-auto h-10 rounded-full border px-4 text-sm font-medium', filter === 'busy' ? 'border-brand bg-brand-50 text-brand-700' : 'border-line bg-surface text-ink-2')}>
              {filter === 'busy' ? 'Showing busy' : 'Busy only'}
            </button>
          </div>

          {floor.error ? <ErrorState error={floor.error} onRetry={() => floor.refetch()} /> : floor.isLoading ? (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
          ) : tables.length === 0 ? (
            <EmptyState icon={<Users />} title={filter === 'busy' ? 'No busy tables' : 'No tables yet'} body={filter === 'busy' ? undefined : 'Ask the owner to add tables in the console.'} />
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
              {tables.map((t) => <TableTile key={t.id} t={t} />)}
            </div>
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2 text-xs text-ink-3">
            {(Object.keys(STYLE) as TableState[]).map((s) => <span key={s} className="flex items-center gap-1.5"><span className={cn('size-3 rounded border', STYLE[s].tile)} />{STYLE[s].label}</span>)}
          </div>
        </div>
      </div>
    </div>
  )
}

function TableTile({ t }: { t: FloorTable }) {
  const s = STYLE[t.state]
  return (
    <Link to={`/waiter/table/${t.id}`} className={cn('relative flex h-28 flex-col justify-between rounded-xl border p-3 shadow-card transition-transform active:scale-95', s.tile)}>
      <div className="flex items-start justify-between">
        <span className="text-xl font-semibold">{t.label}</span>
        {t.state === 'READY_TO_SERVE' && <BellRing className="size-5 animate-pulse" />}
      </div>
      {t.state === 'FREE' ? (
        <span className="flex items-center gap-1 text-xs text-ink-3"><Users className="size-3.5" />{t.seats}</span>
      ) : (
        <div className="text-xs">
          <p className="num font-semibold">{money(t.total)}</p>
          <p className="opacity-80">{t.since ? `${minutesSince(t.since)} min` : ''}{t.guests ? ` · ${t.guests} pax` : ''}</p>
        </div>
      )}
    </Link>
  )
}
