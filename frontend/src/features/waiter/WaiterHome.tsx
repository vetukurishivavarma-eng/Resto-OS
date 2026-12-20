import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { HandPlatter, Receipt, Users } from 'lucide-react'
import { toast } from 'sonner'
import { post, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useAreas, useCalls, useFloor } from '@/lib/queries'
import type { FloorTable, TableCall } from '@/lib/types'
import { cn } from '@/lib/utils'
import { EmptyState, ErrorState } from '@/components/ui/misc'
import { OfflineBanner, OutletPicker, StaffBar } from '@/components/Shell'
import { useLimits, FloorLegend, FloorMap, clock, reasonLabel, tableWait, useCallChime, useNow, waitLabel, waitedS } from '@/components/floor/FloorMap'

/**
 * Waiter's floor map. A table with a guest calling glows with a 2-minute countdown; tap the middle of
 * that table when you reach it. Tapping any other table opens it to take or add to the order.
 */
export function WaiterHome() {
  const floor = useFloor()
  const calls = useCalls()
  const areas = useAreas()
  const now = useNow()
  const limits = useLimits()
  const nav = useNavigate()
  const qc = useQueryClient()
  const [arrived, setArrived] = useState<Record<string, number>>({})
  const me = useAuth((s) => s.me)!
  const tables = floor.data ?? []
  const byId = new Map(tables.map((t) => [t.id, t]))
  // Sections: a waiter sees calls from their own tables (and unassigned ones) at once; anyone else's after the time limit.
  const boss = me.role === 'OWNER' || me.role === 'MANAGER'
  const mine = (tableId: string) => { const w = byId.get(tableId)?.waiterId; return boss || !w || w === me.id }
  const visibleCalls = (calls.data ?? []).filter((c) => c.arrivedAt || mine(c.tableId) || waitedS(c, now) > limits.CALL)
  useCallChime(visibleCalls)

  const arrive = useMutation({
    mutationFn: (t: FloorTable) => post<TableCall | null>(`/api/tables/${t.id}/arrive`),
    onSuccess: (c, t) => {
      setArrived((a) => ({ ...a, [t.id]: Date.now() }))
      navigator.vibrate?.(60)
      toast.success(c?.responseSeconds != null ? `Reached table ${t.label} in ${clock(c.responseSeconds)}` : `Table ${t.label}`)
      qc.invalidateQueries({ queryKey: ['calls'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const open = visibleCalls.filter((c) => !c.arrivedAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const section = tables.filter((t) => t.waiterId === me.id).map((t) => t.label)
  const lateIds = new Set(tables.filter((t) => tableWait(t, now, limits)?.late).map((t) => t.id))
  const attention = tables.filter((t) => (mine(t.id) || lateIds.has(t.id)) && (t.state === 'READY_TO_SERVE' || t.state === 'BILL_REQUESTED' || lateIds.has(t.id)))

  return (
    <div className="flex h-full flex-col">
      <StaffBar title={<><span>Floor</span><OutletPicker className="w-auto max-w-40" /></>} />
      <OfflineBanner />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl space-y-3 p-3 sm:p-4">
          {section.length > 0 && <p className="eyebrow text-ink-3">Your section: <span className="num text-ink">{section.join(' · ')}</span></p>}
          {open.length > 0 && <p className="text-xs text-ink-3">At the table? Scan its QR with your phone camera, or tap it on the map.</p>}
          {open.map((c) => {
            const w = waitedS(c, now), late = w > limits.CALL
            const t = tables.find((x) => x.id === c.tableId)
            return (
              <button key={c.id} onClick={() => t && arrive.mutate(t)} className={cn('ticker-in flex w-full items-center gap-3 rounded-md px-4 py-3 text-left', late ? 'bg-danger text-white' : 'bg-accent text-ink')}>
                <span className="num flex size-11 shrink-0 items-center justify-center rounded-sm bg-ink text-lg font-extrabold text-paper">{c.tableLabel}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{reasonLabel(c.reason)}</span>
                  <span className="block text-xs opacity-80">{!mine(c.tableId) ? `Passed to you: ${byId.get(c.tableId)?.waiterName ?? 'their waiter'} hasn't reached it` : 'Tap here or the table when you reach it'}</span>
                </span>
                <span className="num text-xl font-extrabold">{late ? `+${clock(w - limits.CALL)}` : clock(limits.CALL - w)}</span>
              </button>
            )
          })}
          {attention.map((t) => (
            <Link key={t.id} to={`/waiter/table/${t.id}`} className={cn('flex items-center gap-3 rounded-md border px-4 py-2.5', lateIds.has(t.id) ? 'border-danger bg-danger-50 text-danger' : t.state === 'READY_TO_SERVE' ? 'border-ok/40 bg-ok-50 text-ok' : 'border-info/30 bg-info-50 text-info')}>
              {t.state === 'READY_TO_SERVE' ? <HandPlatter className="size-5" /> : <Receipt className="size-5" />}
              <span className="flex-1 text-[15px] font-semibold">Table {t.label}: {lateIds.has(t.id) ? `${waitLabel(tableWait(t, now, limits)!.kind).toLowerCase()} for ${Math.floor(tableWait(t, now, limits)!.seconds / 60)} min` : t.state === 'READY_TO_SERVE' ? 'food is ready to serve' : 'bill requested'}</span>
            </Link>
          ))}

          {floor.error ? <ErrorState error={floor.error} onRetry={() => floor.refetch()} /> : floor.isLoading || !areas.data ? (
            <div className="flex flex-wrap gap-3 p-2">{Array.from({ length: 9 }, (_, i) => <div key={i} className="drop-in size-24 rounded-md border-2 border-dashed border-ink/20" style={{ animationDelay: `${i * 60}ms` }} />)}</div>
          ) : tables.length === 0 ? (
            <EmptyState icon={<Users />} title="No tables yet" body="Ask the owner to add tables in the console." />
          ) : (
            <FloorMap limits={limits} tables={tables} areas={areas.data} calls={calls.data ?? []} now={now} arrived={arrived}
              onTap={(t, call) => (call ? arrive.mutate(t) : nav(`/waiter/table/${t.id}`))} />
          )}
          <FloorLegend className="pt-1" />
        </div>
      </div>
    </div>
  )
}
