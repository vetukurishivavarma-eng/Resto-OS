import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ClipboardList, Search } from 'lucide-react'
import { get } from '@/lib/api'
import { money, time, today } from '@/lib/format'
import { useOpenOrders } from '@/lib/queries'
import type { Order } from '@/lib/types'
import { Dialog } from '@/components/ui/dialog'
import { Input, Segmented } from '@/components/ui/form'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/misc'
import { OrderStatusBadge, PaymentBadge, orderWhere } from '@/components/status'
import { OrderPanel } from '../pos/OrderPanel'

export function OrdersPage() {
  const [tab, setTab] = useState<'running' | 'history'>('running')
  return (
    <div className="space-y-4">
      <Segmented value={tab} onChange={setTab} options={[{ value: 'running', label: 'Running now' }, { value: 'history', label: 'History' }]} />
      {tab === 'running' ? <RunningList /> : <HistoryView />}
    </div>
  )
}

function RunningList() {
  const q = useOpenOrders()
  const [open, setOpen] = useState<string>()
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return (
    <>
      <OrderTable orders={q.data} loading={q.isLoading} onOpen={setOpen} empty="No running orders right now." />
      <OrderDrawer id={open} onClose={() => setOpen(undefined)} />
    </>
  )
}

/** Day's orders with search; shared with the cashier's History tab. */
export function HistoryView() {
  const [date, setDate] = useState(today())
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string>()
  const list = useQuery({ queryKey: ['orders', 'history', date, q], queryFn: () => get<Order[]>(`/api/orders/history?date=${date}&q=${encodeURIComponent(q)}`) })
  const settled = list.data?.filter((o) => o.status === 'COMPLETED') ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className="w-44" aria-label="Date" />
        <div className="relative min-w-56 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order no, name or phone" className="pl-9" />
        </div>
        {list.data && <p className="ml-auto text-sm text-ink-3">{list.data.length} orders · {settled.length} settled · <span className="num font-medium text-ink">{money(settled.reduce((s, o) => s + o.total, 0))}</span></p>}
      </div>
      {list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : <OrderTable orders={list.data} loading={list.isLoading} onOpen={setOpen} empty="No orders on this day." />}
      <OrderDrawer id={open} onClose={() => setOpen(undefined)} />
    </div>
  )
}

function OrderTable({ orders, loading, onOpen, empty }: { orders?: Order[]; loading: boolean; onOpen: (id: string) => void; empty: string }) {
  if (loading) return <Card className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</Card>
  if (!orders?.length) return <Card><EmptyState icon={<ClipboardList />} title={empty} /></Card>
  return (
    <Card className="overflow-hidden">
      <table className="w-full text-sm">
        <thead className="border-b border-line bg-subtle text-left text-xs text-ink-3">
          <tr>
            <th className="px-4 py-2.5 font-medium">Order</th>
            <th className="px-4 py-2.5 font-medium">Where</th>
            <th className="hidden px-4 py-2.5 font-medium md:table-cell">Time</th>
            <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Items</th>
            <th className="px-4 py-2.5 font-medium">Status</th>
            <th className="px-4 py-2.5 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {orders.map((o) => (
            <tr key={o.id} onClick={() => onOpen(o.id)} className="cursor-pointer hover:bg-subtle">
              <td className="num px-4 py-3 font-medium">#{o.orderNo}</td>
              <td className="px-4 py-3">{orderWhere(o)}{o.customerName ? <span className="text-ink-3"> · {o.customerName}</span> : null}</td>
              <td className="num hidden px-4 py-3 text-ink-2 md:table-cell">{time(o.createdAt)}</td>
              <td className="hidden px-4 py-3 text-ink-2 sm:table-cell">{o.items.filter((i) => !i.cancelled).reduce((s, i) => s + i.quantity, 0)}</td>
              <td className="px-4 py-3"><div className="flex flex-wrap gap-1"><OrderStatusBadge status={o.status} /><PaymentBadge order={o} /></div></td>
              <td className="num px-4 py-3 text-right font-medium">{money(o.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

function OrderDrawer({ id, onClose }: { id?: string; onClose: () => void }) {
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()} title="Order details" side>
      <div className="-mx-5 -my-4 h-full">{id && <OrderPanel orderId={id} />}</div>
    </Dialog>
  )
}
