import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRightLeft, BadgePercent, ChefHat, CircleSlash, HandPlatter, Plus, Printer, ReceiptText, RotateCcw, Trash2, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { del, get, post, errorMessage } from '@/lib/api'
import { can, useAuth } from '@/lib/auth'
import { dateTime, money, time, titleCase } from '@/lib/format'
import { useOrder } from '@/lib/queries'
import type { FloorTable, Order, PayMethod } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input, Segmented } from '@/components/ui/form'
import { ErrorState, Skeleton } from '@/components/ui/misc'
import { KitchenBadge, OrderStatusBadge, PaymentBadge, methodLabel, orderWhere } from '@/components/status'
import { ReasonDialog } from '@/components/ReasonDialog'
import { PaymentDialog, openReceipt } from './PaymentDialog'
import { DiscountDialog } from './DiscountDialog'

/** Everything you can do with one existing order. Buttons appear only when the user may use them. */
export function OrderPanel({ orderId, onAddItems, onClosed }: { orderId: string; onAddItems?: (o: Order) => void; onClosed?: () => void }) {
  const me = useAuth((s) => s.me)
  const qc = useQueryClient()
  const { data: o, isLoading, error, refetch } = useOrder(orderId)
  const [dialog, setDialog] = useState<'pay' | 'discount' | 'cancel' | 'refund' | 'move' | { remove: string } | null>(null)

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['order', orderId] })
    qc.invalidateQueries({ queryKey: ['orders'] })
    qc.invalidateQueries({ queryKey: ['floor'] })
  }
  const act = useMutation({
    mutationFn: ({ path, body, method = 'POST' }: { path: string; body?: unknown; method?: 'POST' | 'DELETE' }) =>
      method === 'DELETE' ? del<Order>(`/api/orders/${orderId}${path}`) : post<Order>(`/api/orders/${orderId}${path}`, body),
    onSuccess: (_, v) => {
      refresh()
      setDialog(null)
      if (v.path === '/cancel') { toast.success('Order cancelled'); onClosed?.() }
      if (v.path === '/kot') toast.success('Sent to kitchen')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (isLoading) return <div className="space-y-3 p-5"><Skeleton className="h-6 w-40" /><Skeleton className="h-40" /></div>
  if (error || !o) return <ErrorState error={error} onRetry={() => refetch()} />

  const open = o.status !== 'COMPLETED' && o.status !== 'CANCELLED'
  const unsent = o.items.filter((i) => !i.cancelled && !i.sentToKitchen).length
  const ready = o.tickets.some((t) => t.status === 'READY')
  const live = o.items.filter((i) => !i.cancelled)
  const removed = o.items.filter((i) => i.cancelled)
  const mayRemove = (sent: boolean) => open && (!sent || can(me, 'ORDER_ITEM_REMOVE')) && (!o.invoiceNo || can(me, 'BILL_EDIT'))

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-lg font-semibold">{orderWhere(o)} <span className="font-normal text-ink-3">· #{o.orderNo}</span></p>
            <p className="text-xs text-ink-3">{dateTime(o.createdAt)}{o.createdByName ? ` · by ${o.createdByName}` : ''}{o.guests ? ` · ${o.guests} guests` : ''}{o.invoiceNo ? ` · ${o.invoiceNo}` : ''}</p>
          </div>
          <div className="flex flex-col items-end gap-1"><OrderStatusBadge status={o.status} /><PaymentBadge order={o} /></div>
        </div>
        {(o.customerName || o.customerPhone) && <p className="mt-2 text-sm text-ink-2">{[o.customerName, o.customerPhone].filter(Boolean).join(' · ')}</p>}
        {o.notes && <p className="mt-2 rounded-md bg-warn-50 px-2 py-1 text-sm text-warn">Note: {o.notes}</p>}
        {o.billRequested && open && <p className="mt-2 rounded-md bg-info-50 px-2 py-1 text-sm font-medium text-info">Guest asked for the bill</p>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
        <ul className="divide-y divide-line">
          {live.map((i) => (
            <li key={i.id} className="flex items-start gap-3 py-2.5">
              <span className="num w-6 shrink-0 pt-0.5 text-sm font-semibold">{i.quantity}×</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{i.name}{i.variantName && <span className="font-normal text-ink-2"> ({i.variantName})</span>}</p>
                {i.addonsLabel && <p className="text-xs text-ink-3">+ {i.addonsLabel}</p>}
                {i.notes && <p className="text-xs text-warn">“{i.notes}”</p>}
                <div className="mt-1"><KitchenBadge status={i.kitchenStatus} /></div>
              </div>
              <span className="num pt-0.5 text-sm">{money(i.lineTotal)}</span>
              {mayRemove(i.sentToKitchen) && (
                <Button variant="ghost" size="iconSm" aria-label={`Remove ${i.name}`} onClick={() => (i.sentToKitchen ? setDialog({ remove: i.id }) : act.mutate({ path: `/items/${i.id}`, method: 'DELETE' }))}><Trash2 /></Button>
              )}
            </li>
          ))}
        </ul>
        {removed.length > 0 && (
          <details className="mt-2 text-xs text-ink-3">
            <summary className="cursor-pointer">{removed.length} removed item{removed.length > 1 ? 's' : ''}</summary>
            <ul className="mt-1 space-y-0.5">{removed.map((i) => <li key={i.id} className="line-through">{i.quantity}× {i.name}</li>)}</ul>
          </details>
        )}

        <div className="mt-4 space-y-1 rounded-xl bg-subtle p-3 text-sm">
          <Row k="Items" v={money(o.subtotal)} />
          {o.discountAmount > 0 && <Row k={`Discount · ${o.discountReason ?? ''}`} v={`− ${money(o.discountAmount)}`} />}
          {o.serviceCharge > 0 && <Row k="Service charge" v={money(o.serviceCharge)} />}
          <Row k="GST" v={money(o.taxTotal)} />
          {o.roundOff !== 0 && <Row k="Round off" v={money(o.roundOff)} />}
          <div className="flex justify-between border-t border-line pt-1.5 font-semibold"><span>Total</span><span className="num">{money(o.total)}</span></div>
          {o.paidTotal > 0 && <Row k="Paid" v={money(o.paidTotal)} />}
          {o.refundedTotal > 0 && <Row k="Refunded" v={`− ${money(o.refundedTotal)}`} />}
        </div>

        {o.payments && o.payments.length > 0 && (
          <div className="mt-4">
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-3">Payments</h4>
            {o.payments.map((p) => <Row key={p.id} k={`${methodLabel(p.method)} · ${time(p.createdAt)}${p.reference ? ` · ${p.reference}` : ''}`} v={money(p.amount)} />)}
            {o.refunds?.map((r) => <Row key={r.id} k={`Refund ${methodLabel(r.method)} · ${r.reason}`} v={`− ${money(r.amount)}`} />)}
          </div>
        )}
        {o.history && (
          <div className="mt-4">
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-3">Timeline</h4>
            <ol className="space-y-1 text-xs text-ink-2">
              {o.history.map((h, i) => (
                <li key={i} className="flex gap-2"><span className="num w-16 shrink-0 text-ink-3">{time(h.at)}</span><span>{titleCase(h.toStatus)}{h.note ? ` · ${h.note}` : ''}{h.by ? ` · ${h.by}` : ''}</span></li>
              ))}
            </ol>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-line bg-subtle p-3">
        {open && onAddItems && <Button size="lg" onClick={() => onAddItems(o)}><Plus />Add items</Button>}
        {open && unsent > 0 && <Button size="lg" variant="subtle" loading={act.isPending} onClick={() => act.mutate({ path: '/kot', body: {} })}><ChefHat />Send {unsent} to kitchen</Button>}
        {open && ready && <Button size="lg" variant="subtle" onClick={() => act.mutate({ path: '/served' })}><HandPlatter />Mark served</Button>}
        {open && can(me, 'DISCOUNT_APPLY') && o.paidTotal === 0 && <Button size="lg" onClick={() => setDialog('discount')}><BadgePercent />Discount</Button>}
        {open && o.orderType === 'DINE_IN' && can(me, 'TABLE_TRANSFER') && <Button size="lg" onClick={() => setDialog('move')}><ArrowRightLeft />Move table</Button>}
        {can(me, 'BILL_SETTLE') && <Button size="lg" onClick={() => openReceipt(o.id)} disabled={!o.invoiceNo && !open}><Printer />{open ? 'Print bill' : 'Reprint'}</Button>}
        {!open && o.status === 'COMPLETED' && can(me, 'REFUND') && o.paidTotal > o.refundedTotal && <Button size="lg" onClick={() => setDialog('refund')}><RotateCcw />Refund</Button>}
        {open && <Button size="lg" variant="dangerOutline" onClick={() => setDialog('cancel')}><CircleSlash />Cancel order</Button>}
        {open && can(me, 'BILL_SETTLE') && live.length > 0 && (
          <Button size="lg" variant="primary" className="col-span-2" onClick={() => setDialog('pay')}><Wallet />Take payment · {money(o.balance)}</Button>
        )}
      </div>

      {dialog === 'pay' && <PaymentDialog orderId={o.id} onClose={() => setDialog(null)} onDone={() => { refresh(); onClosed?.() }} />}
      {dialog === 'discount' && <DiscountDialog order={o} onClose={() => setDialog(null)} />}
      {dialog === 'cancel' && (
        <ReasonDialog title={`Cancel order #${o.orderNo}?`} description="The kitchen will see it as cancelled. This is logged." danger confirmLabel="Cancel order" loading={act.isPending}
          suggestions={['Customer left', 'Ordered by mistake', 'Took too long', 'Duplicate order']} onClose={() => setDialog(null)}
          onConfirm={(reason) => act.mutate({ path: '/cancel', body: { reason } })} />
      )}
      {dialog && typeof dialog === 'object' && 'remove' in dialog && (() => {
        const it = o.items.find((i) => i.id === dialog.remove)!
        return (
          <ReasonDialog title={`Remove ${it.name}?`} description="The kitchen already has this item; it will be struck off their ticket." danger confirmLabel="Remove item" loading={act.isPending}
            suggestions={['Customer changed mind', 'Out of stock', 'Wrong item entered', 'Took too long']} onClose={() => setDialog(null)}
            onConfirm={(reason) => act.mutate({ path: `/items/${it.id}?reason=${encodeURIComponent(reason)}`, method: 'DELETE' })} />
        )
      })()}
      {dialog === 'refund' && <RefundDialog order={o} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'move' && <MoveTableDialog order={o} onClose={() => setDialog(null)} onDone={refresh} />}
    </div>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between gap-3 text-ink-2"><span className="truncate">{k}</span><span className="num shrink-0">{v}</span></div>
}

function RefundDialog({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => void }) {
  const max = Math.round((order.paidTotal - order.refundedTotal) * 100) / 100
  const [amount, setAmount] = useState(String(max))
  const [method, setMethod] = useState<PayMethod>(order.payments?.[0]?.method ?? 'CASH')
  const m = useMutation({
    mutationFn: (reason: string) => post(`/api/orders/${order.id}/refund`, { method, amount: Number(amount), reason }),
    onSuccess: () => { toast.success('Refund recorded'); onDone(); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <ReasonDialog title={`Refund on #${order.orderNo}`} description={`Up to ${money(max)} can be refunded. Logged with your name.`} confirmLabel="Record refund" danger
      suggestions={['Food quality', 'Wrong item served', 'Billing mistake', 'Long wait']} onClose={onClose} loading={m.isPending} onConfirm={(r) => m.mutate(r)}>
      <Segmented value={method} onChange={setMethod} className="w-full" options={[{ value: 'CASH', label: 'Cash' }, { value: 'UPI', label: 'UPI' }, { value: 'CARD', label: 'Card' }]} />
      <Input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Refund amount" />
      {Number(amount) > max && <p className="text-xs text-danger">More than can be refunded</p>}
    </ReasonDialog>
  )
}

function MoveTableDialog({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => void }) {
  const floor = useQuery({ queryKey: ['floor'], queryFn: () => get<FloorTable[]>('/api/floor') })
  const m = useMutation({
    mutationFn: (tableId: string) => post(`/api/orders/${order.id}/transfer`, { tableId }),
    onSuccess: () => { toast.success('Table changed'); onDone(); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const free = floor.data?.filter((t) => t.state === 'FREE') ?? []
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Move ${order.tableLabel} to…`} size="sm">
      {floor.isLoading ? <Skeleton className="h-24" /> : free.length === 0 ? <p className="text-sm text-ink-3">No free tables right now.</p> : (
        <div className="grid grid-cols-4 gap-2">
          {free.map((t) => (
            <button key={t.id} disabled={m.isPending} onClick={() => m.mutate(t.id)} className={cn('h-14 rounded-lg border border-line text-sm font-semibold hover:border-brand hover:bg-brand-50')}>{t.label}</button>
          ))}
        </div>
      )}
      <p className="mt-3 flex items-center gap-1 text-xs text-ink-3"><ReceiptText className="size-3.5" />The order, bill and kitchen tickets move with it.</p>
    </Dialog>
  )
}
