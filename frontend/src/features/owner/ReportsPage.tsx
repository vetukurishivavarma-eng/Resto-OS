import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChefHat, MessageCircle, Printer, ScrollText } from 'lucide-react'
import { get } from '@/lib/api'
import { can, useAuth } from '@/lib/auth'
import { dateTime, money, titleCase, today } from '@/lib/format'
import { channelLabel, methodLabel } from '@/components/status'
import type { AuditEntry, DayClose, KitchenSpeed } from '@/lib/types'
import { whatsapp } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input, Segmented } from '@/components/ui/form'
import { Card, CardHeader, EmptyState, ErrorState, Skeleton, Stat } from '@/components/ui/misc'

export function ReportsPage() {
  const me = useAuth((s) => s.me)!
  const [tab, setTab] = useState<'day' | 'kitchen' | 'audit'>('day')
  return (
    <div className="space-y-4">
      <Segmented value={tab} onChange={setTab} options={[{ value: 'day', label: 'Day close' }, ...(can(me, 'REPORTS_VIEW') ? [{ value: 'kitchen' as const, label: 'Kitchen speed' }, { value: 'audit' as const, label: 'Activity log' }] : [])]} />
      {tab === 'day' ? <DayCloseReport /> : tab === 'kitchen' ? <KitchenSpeedView /> : <AuditLogView />}
    </div>
  )
}

/** End-of-day summary for one outlet; used by cashiers and owners. */
export function DayCloseReport() {
  const [date, setDate] = useState(today())
  const q = useQuery({ queryKey: ['day', date], queryFn: () => get<DayClose>(`/api/reports/day?date=${date}`) })
  const d = q.data
  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center gap-2">
        <Input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className="w-44" aria-label="Date" />
        <Button onClick={() => window.print()} disabled={!d}><Printer />Print</Button>
        <Button disabled={!d} onClick={() => d && window.open(whatsapp(closingText(d)), '_blank', 'noopener')}><MessageCircle />Send on WhatsApp</Button>
        {d && <p className="text-sm text-ink-3">{d.outletName}</p>}
      </div>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d ? <Skeleton className="h-72 rounded-xl" /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Net sales (incl. GST)" value={money(d.netSales)} sub={`${d.completedOrders} bills`} />
            <Stat label="Average bill" value={money(d.averageOrderValue)} />
            <Stat label="Collected" value={money(d.netCollection)} sub={d.refunded > 0 ? `after ${money(d.refunded)} refunds` : 'cash + card + UPI'} />
            <Stat label="Still open" value={d.openOrders} sub={d.openOrders ? `${money(d.openOrdersValue)} unbilled` : 'All bills settled'} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader title="Sales breakdown" />
              <dl className="space-y-1.5 px-5 pb-5 text-sm">
                <Row k="Items (before tax)" v={d.grossSales} />
                <Row k="Discounts" v={-d.discounts} />
                {d.serviceCharge > 0 && <Row k="Service charge" v={d.serviceCharge} />}
                <Row k="CGST" v={d.cgst} />
                <Row k="SGST" v={d.sgst} />
                {d.otherTax > 0 && <Row k="Other tax" v={d.otherTax} />}
                <Row k="Round off" v={d.roundOff} />
                <div className="flex justify-between border-t border-line pt-1.5 font-semibold"><dt>Net sales</dt><dd className="num">{money(d.netSales)}</dd></div>
                <p className="pt-2 text-xs text-ink-3">{d.cancelledOrders} cancelled order{d.cancelledOrders === 1 ? '' : 's'} ({money(d.cancelledValue)}) not counted.</p>
              </dl>
            </Card>
            <Card>
              <CardHeader title="Payments received" description="Cash in the drawer should match the cash line" />
              <dl className="space-y-1.5 px-5 pb-5 text-sm">
                {d.payments.length === 0 && <p className="text-ink-3">No payments.</p>}
                {d.payments.map((p) => <Row key={p.method} k={`${methodLabel(p.method)} (${p.count})`} v={p.amount} />)}
                {d.refunds.map((p) => <Row key={'r' + p.method} k={`Refunds ${methodLabel(p.method)} (${p.count})`} v={-p.amount} />)}
                <div className="flex justify-between border-t border-line pt-1.5 font-semibold"><dt>Net collected</dt><dd className="num">{money(d.netCollection)}</dd></div>
              </dl>
            </Card>
            {d.channels.some((c) => c.channel !== 'DIRECT') && (
              <Card>
                <CardHeader title="Swiggy & Zomato" description="Commission is estimated from the % in Settings" />
                <dl className="space-y-1.5 px-5 pb-5 text-sm">
                  {d.channels.filter((c) => c.channel !== 'DIRECT').map((c) => (
                    <div key={c.channel} className="space-y-1">
                      <Row k={`${channelLabel(c.channel)} sales (${c.orders})`} v={c.sales} />
                      <Row k={`${channelLabel(c.channel)} commission`} v={-c.commission} />
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-line pt-1.5 font-semibold"><dt>Due from platforms</dt><dd className="num">{money(d.channels.filter((c) => c.channel !== 'DIRECT').reduce((s, c) => s + c.net, 0))}</dd></div>
                </dl>
              </Card>
            )}
            <Card>
              <CardHeader title="Best sellers" />
              {d.topItems.length === 0 ? <EmptyState title="No sales" className="py-6" /> : (
                <ol className="space-y-1.5 px-5 pb-5 text-sm">
                  {d.topItems.map((t) => <li key={t.name} className="flex justify-between gap-2"><span className="truncate">{t.name}</span><span className="num shrink-0 text-ink-2">{t.quantity} · {money(t.revenue)}</span></li>)}
                </ol>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

/** The day-close as a WhatsApp message for the owner or partners. */
export function closingText(d: DayClose) {
  const r = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN')
  const lines = [
    `*${d.outletName} · day close ${new Date(d.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}*`,
    `Net sales: *${r(d.netSales)}* (${d.completedOrders} bills, avg ${r(d.averageOrderValue)})`,
    `Collected: ${r(d.netCollection)}`,
    ...d.payments.map((p) => `  · ${methodLabel(p.method)}: ${r(p.amount)}`),
    ...(d.channels.filter((c) => c.channel !== 'DIRECT').length ? ['Delivery apps:', ...d.channels.filter((c) => c.channel !== 'DIRECT').map((c) => `  · ${channelLabel(c.channel)}: ${c.orders} orders, ${r(c.sales)} (you keep ~${r(c.net)})`)] : []),
    d.discounts > 0 ? `Discounts: ${r(d.discounts)}` : '',
    d.cancelledOrders > 0 ? `Cancelled: ${d.cancelledOrders} (${r(d.cancelledValue)})` : '',
    d.refunded > 0 ? `Refunds: ${r(d.refunded)}` : '',
    d.openOrders > 0 ? `⚠ Still open: ${d.openOrders} bills, ${r(d.openOrdersValue)}` : 'All bills settled ✓',
    d.topItems.length ? `Top: ${d.topItems.slice(0, 3).map((i) => `${i.name} ×${i.quantity}`).join(', ')}` : '',
  ]
  return lines.filter(Boolean).join('\n')
}

function KitchenSpeedView() {
  const [days, setDays] = useState('7')
  const q = useQuery({ queryKey: ['kitchen-speed', days], queryFn: () => get<KitchenSpeed>(`/api/reports/kitchen?days=${days}`) })
  const d = q.data
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!d) return <Skeleton className="h-72 rounded-xl" />
  const maxAvg = Math.max(1, ...d.hours.map((h) => h.avgMinutes))
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Segmented value={days} onChange={setDays} options={[{ value: '1', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }]} /></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><ChefHat className="size-4" />Slowest dishes</span>} description="Average time from KOT to ready, against the kitchen time set on the dish." />
          {d.dishes.length === 0 ? <EmptyState className="py-10" title="No cooked tickets in this period" /> : (
            <ul className="divide-y divide-line">
              {d.dishes.map((x) => {
                const over = x.avgMinutes > x.targetMinutes
                return (
                  <li key={x.name} className="px-5 py-2.5">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-medium">{x.name}</span>
                      <span className={cn('num font-semibold', over ? 'text-danger' : 'text-ok')}>{x.avgMinutes} <span className="font-normal text-ink-3">/ {x.targetMinutes} min</span></span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-ink/8"><div className={cn('h-full rounded-full', over ? 'bg-danger' : 'bg-ok')} style={{ width: `${Math.min(100, (x.avgMinutes / Math.max(x.targetMinutes, x.avgMinutes)) * 100)}%` }} /></div>
                    <p className="num mt-1 text-xs text-ink-3">{x.tickets} tickets{x.late ? ` · ${x.late} late` : ''}</p>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="When the kitchen slows down" description="Average minutes per ticket, by the hour it was sent. Staff up where the bars turn red." />
          {d.hours.length === 0 ? <EmptyState className="py-10" title="No data yet" /> : (
            <div className="flex h-56 items-end gap-1.5 px-5 pb-5">
              {d.hours.map((h) => (
                <div key={h.hour} className="flex flex-1 flex-col items-center gap-1" title={`${h.tickets} tickets, ${h.late} late`}>
                  <span className="num text-[10px] text-ink-3">{h.avgMinutes}</span>
                  <div className={cn('w-full rounded-t-sm', h.late / h.tickets > 0.25 ? 'bg-danger' : 'bg-ink')} style={{ height: `${(h.avgMinutes / maxAvg) * 150}px` }} />
                  <span className="num text-[10px] text-ink-2">{h.hour % 12 || 12}{h.hour < 12 ? 'a' : 'p'}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}

function Row({ k, v }: { k: string; v: number }) {
  return <div className="flex justify-between text-ink-2"><dt>{k}</dt><dd className="num">{v < 0 ? `− ${money(-v)}` : money(v)}</dd></div>
}

function AuditLogView() {
  const q = useQuery({ queryKey: ['audit'], queryFn: () => get<AuditEntry[]>('/api/reports/audit') })
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return (
    <Card>
      <CardHeader title="Sensitive actions" description="Discounts, cancellations, removed items, refunds, reprints and staff changes" />
      {!q.data ? <div className="space-y-2 px-5 pb-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-8" />)}</div> : q.data.length === 0 ? (
        <EmptyState icon={<ScrollText />} title="Nothing logged yet" />
      ) : (
        <ul className="divide-y divide-line text-sm">
          {q.data.map((a) => (
            <li key={a.id} className="grid gap-1 px-5 py-2.5 sm:grid-cols-[150px_180px_1fr]">
              <span className="num text-ink-3">{dateTime(a.createdAt)}</span>
              <span className="font-medium">{titleCase(a.action)}</span>
              <span className="text-ink-2">{a.details}{a.userName ? <span className="text-ink-3"> · {a.userName}</span> : null}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
