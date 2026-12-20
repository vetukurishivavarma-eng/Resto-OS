import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowDownRight, ArrowUpRight, Info } from 'lucide-react'
import { get } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { money } from '@/lib/format'
import { channelLabel, methodLabel } from '@/components/status'
import type { Overview } from '@/lib/types'
import { Card, CardHeader, EmptyState, ErrorState, Skeleton, Stat } from '@/components/ui/misc'
import { Segmented } from '@/components/ui/form'
import { cn } from '@/lib/utils'

export function OverviewPage() {
  const me = useAuth((s) => s.me)!
  const [scope, setScope] = useState<'outlet' | 'all'>('outlet')
  const q = useQuery({ queryKey: ['overview', scope], queryFn: () => get<Overview>(`/api/reports/overview?allOutlets=${scope === 'all'}`), refetchInterval: 60_000 })

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const d = q.data
  const delta = d && d.yesterdaySales > 0 ? ((d.todaySales - d.yesterdaySales) / d.yesterdaySales) * 100 : null
  const multi = me.outlets.length > 1

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Good {greeting()}, {me.name.split(' ')[0]}</h2>
          <p className="text-sm text-ink-3">Today so far{scope === 'all' ? ', all outlets' : ''}. Figures are from settled bills.</p>
        </div>
        {multi && <Segmented value={scope} onChange={setScope} options={[{ value: 'outlet', label: 'This outlet' }, { value: 'all', label: 'All outlets' }]} />}
      </div>

      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!d ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[100px] rounded-xl" />) : <>
          <Stat label="Today's sales" value={money(d.todaySales)} sub={delta === null ? 'No sales yesterday to compare' : (
            <span className={cn('inline-flex items-center gap-0.5 font-medium', delta >= 0 ? 'text-brand' : 'text-danger')}>
              {delta >= 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}{Math.abs(delta).toFixed(0)}% vs yesterday ({money(d.yesterdaySales)})
            </span>)} />
          <Stat label="Bills settled" value={d.todayOrders} sub={`${d.runningOrders} running now`} />
          <Stat label="Average bill" value={money(d.averageOrderValue)} />
          <Stat label="Discounts given" value={money(d.discountsToday)} sub={d.todaySales > 0 ? `${((d.discountsToday / (d.todaySales + d.discountsToday)) * 100).toFixed(1)}% of sales` : undefined} />
        </>}
      </div>

      <div className="stagger grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Sales, last 7 days" description="Settled bills including GST" />
          <div className="h-64 px-2 pb-4">
            {!d ? <Skeleton className="mx-3 h-56" /> : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={d.trend.map((p) => ({ ...p, label: new Date(p.day + 'T00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }) }))} margin={{ left: 8, right: 16, top: 8 }}>
                  <defs>
                    <linearGradient id="sales" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#E2A11B" stopOpacity={0.35} /><stop offset="1" stopColor="#E2A11B" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="#DCD3C2" strokeDasharray="2 4" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#847B6C', fontFamily: 'JetBrains Mono Variable' }} />
                  <YAxis tickLine={false} axisLine={false} width={64} tick={{ fontSize: 11, fill: '#847B6C', fontFamily: 'JetBrains Mono Variable' }} tickFormatter={(v) => (v >= 1000 ? `₹${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `₹${v}`)} />
                  <Tooltip cursor={{ stroke: '#1B1915', strokeDasharray: '3 3' }} contentStyle={{ borderRadius: 4, border: '1px solid #1B1915', background: '#FBF8F2', fontSize: 13 }} formatter={(v) => [money(Number(v)), 'Sales']} labelFormatter={(l, p) => `${l} · ${p?.[0]?.payload?.orders ?? 0} bills`} />
                  <Area type="monotone" dataKey="sales" stroke="#1B1915" strokeWidth={2} fill="url(#sales)" dot={{ r: 3, fill: '#1B1915' }} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Top dishes today" description="By quantity sold" />
          {!d ? <div className="space-y-2 px-5 pb-5">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-6" />)}</div> : d.topItems.length === 0 ? (
            <EmptyState title="No sales yet today" className="py-8" />
          ) : (
            <ol className="space-y-3 px-5 pb-5">
              {d.topItems.map((it, i) => (
                <li key={it.name} className="text-sm">
                  <div className="flex justify-between gap-2"><span className="truncate"><span className="num mr-2 text-ink-3">{i + 1}</span>{it.name}</span><span className="num shrink-0 font-medium">{it.quantity}</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-ink/5"><div className="h-full rounded-full bg-brand/70" style={{ width: `${(it.quantity / d.topItems[0].quantity) * 100}%` }} /></div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      <div className="stagger grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="How guests paid today" />
          {!d ? <Skeleton className="mx-5 mb-5 h-20" /> : d.paymentMix.length === 0 ? <EmptyState title="No payments yet" className="py-8" /> : (
            <ul className="space-y-2 px-5 pb-5 text-sm">
              {d.paymentMix.map((m) => {
                const total = d.paymentMix.reduce((s, x) => s + x.amount, 0)
                return (
                  <li key={m.method} className="flex items-center gap-3">
                    <span className="w-24 shrink-0 font-medium">{methodLabel(m.method)}</span>
                    <div className="h-2 flex-1 rounded-full bg-ink/5"><div className="h-full rounded-full bg-brand" style={{ width: `${(m.amount / total) * 100}%` }} /></div>
                    <span className="num w-24 text-right">{money(m.amount)}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        {multi && (
          <Card>
            <CardHeader title="Outlets today" />
            {!d ? <Skeleton className="mx-5 mb-5 h-20" /> : (
              <ul className="divide-y divide-line px-5 pb-3 text-sm">
                {d.outlets.map((o) => <li key={o.outletId} className="flex justify-between py-2"><span>{o.name}</span><span className="num"><span className="text-ink-3">{o.orders} bills · </span>{money(o.sales)}</span></li>)}
              </ul>
            )}
          </Card>
        )}

        <Card className={cn(!multi && 'lg:col-span-2')}>
          <CardHeader title="Where orders came from" description="Today. Commission at the % set for each outlet in Settings." />
          {!d ? <Skeleton className="mx-5 mb-5 h-20" /> : d.channels.length === 0 ? <EmptyState title="No sales yet today" className="py-8" /> : (
            <table className="w-full text-sm">
              <thead><tr className="eyebrow text-left text-ink-3"><th className="px-5 pb-2 font-semibold">Source</th><th className="px-2 pb-2 text-right font-semibold">Bills</th><th className="px-2 pb-2 text-right font-semibold">Sales</th><th className="px-2 pb-2 text-right font-semibold">Commission</th><th className="px-5 pb-2 text-right font-semibold">You keep</th></tr></thead>
              <tbody className="divide-y divide-dashed divide-line">
                {d.channels.map((c) => (
                  <tr key={c.channel}>
                    <td className="px-5 py-2 font-medium">{c.channel === 'DIRECT' ? 'Counter & tables' : channelLabel(c.channel)}</td>
                    <td className="num px-2 py-2 text-right">{c.orders}</td>
                    <td className="num px-2 py-2 text-right">{money(c.sales)}</td>
                    <td className="num px-2 py-2 text-right text-danger">{c.commission > 0 ? `− ${money(c.commission)}` : '—'}</td>
                    <td className="num px-5 py-2 text-right font-semibold">{money(c.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="flex items-center gap-1.5 border-t border-line px-5 py-2.5 text-xs text-ink-3"><Info className="size-3.5" />Sales incl. GST, not profit. Commission is an estimate; check the platform's payout statement.</p>
        </Card>
      </div>
    </div>
  )
}

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'
}
