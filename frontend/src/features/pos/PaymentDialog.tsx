import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, CheckCircle2, CreditCard, Plus, Printer, QrCode, Smartphone, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { post, errorMessage } from '@/lib/api'
import { money, uid } from '@/lib/format'
import type { PayMethod, Receipt } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Dialog } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/form'
import { Skeleton } from '@/components/ui/misc'
import { methodLabel, orderWhere } from '@/components/status'

interface Row { method: PayMethod; amount: string; tendered: string; reference: string }
const METHODS: { m: PayMethod; label: string; icon: typeof Banknote; key: string }[] = [
  { m: 'CASH', label: 'Cash', icon: Banknote, key: '1' },
  { m: 'UPI', label: 'UPI', icon: QrCode, key: '2' },
  { m: 'CARD', label: 'Card', icon: CreditCard, key: '3' },
  { m: 'PLATFORM', label: 'Paid on app', icon: Smartphone, key: '4' },
]

export const openReceipt = (orderId: string) => window.open(`/print/${orderId}`, '_blank', 'width=420,height=720')

/** Generates/refreshes the bill, then records one or more payments. Keyboard: 1/2/3 pick method, Enter confirms. */
export function PaymentDialog({ orderId, onClose, onDone }: { orderId: string; onClose: () => void; onDone?: () => void }) {
  const qc = useQueryClient()
  const bill = useQuery({ queryKey: ['bill', orderId], queryFn: () => post<Receipt>(`/api/orders/${orderId}/bill`), gcTime: 0, staleTime: Infinity, retry: false })
  // 'Paid on app' only for Swiggy/Zomato orders: the platform collected the money.
  const methods = METHODS.filter((x) => x.m !== 'PLATFORM' || (bill.data && bill.data.order.channel !== 'DIRECT'))
  const [rows, setRows] = useState<Row[]>([])
  const [done, setDone] = useState<Receipt>()
  const [requestId] = useState(uid) // stable for this dialog: a retried "Confirm" is applied once

  const due = bill.data?.order.balance ?? 0
  useEffect(() => { if (bill.data) setRows([{ method: bill.data.order.channel !== 'DIRECT' ? 'PLATFORM' : 'CASH', amount: String(bill.data.order.balance), tendered: '', reference: '' }]) }, [bill.data])

  const sum = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0)
  const remaining = Math.round((due - sum) * 100) / 100
  const cashRow = rows.find((r) => r.method === 'CASH')
  const change = cashRow && cashRow.tendered ? Math.max(0, Number(cashRow.tendered) - Number(cashRow.amount)) : 0
  const valid = rows.length > 0 && rows.every((r) => Number(r.amount) > 0 && (r.method !== 'CASH' || !r.tendered || Number(r.tendered) >= Number(r.amount))) && remaining >= 0

  const settle = useMutation({
    mutationFn: () => post<Receipt>(`/api/orders/${orderId}/settle`, {
      clientRequestId: requestId,
      payments: rows.map((r) => ({ method: r.method, amount: Number(r.amount), tendered: r.method === 'CASH' && r.tendered ? Number(r.tendered) : null, reference: r.reference || null })),
    }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['orders'] })
      qc.invalidateQueries({ queryKey: ['order', orderId] })
      qc.invalidateQueries({ queryKey: ['floor'] })
      if (r.order.status === 'COMPLETED') setDone(r)
      else { toast.success(`Part payment recorded. ${money(r.order.balance)} still due.`); onDone?.(); onClose() }
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const splitEqually = (n: number) => {
    const each = Math.floor((due / n) * 100) / 100
    setRows(Array.from({ length: n }, (_, i) => ({ method: rows[i]?.method ?? 'UPI', amount: String(i === n - 1 ? Math.round((due - each * (n - 1)) * 100) / 100 : each), tendered: '', reference: '' })))
  }

  const quickCash = useMemo(() => {
    const a = Number(cashRow?.amount) || 0
    return [...new Set([a, Math.ceil(a / 100) * 100, Math.ceil(a / 500) * 500, Math.ceil(a / 2000) * 2000])].filter((v) => v >= a && v > 0).slice(0, 4)
  }, [cashRow?.amount])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (done) { if (e.key === 'Enter') { e.preventDefault(); onDone?.(); onClose() } return }
      if ((e.target as HTMLElement).tagName === 'INPUT') { if (e.key === 'Enter' && valid) { e.preventDefault(); settle.mutate() } return }
      const m = methods.find((x) => x.key === e.key)
      if (m && rows.length === 1) setRow(0, { method: m.m })
      if (e.key === 'Enter' && valid && !settle.isPending) { e.preventDefault(); settle.mutate() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const o = bill.data?.order
  return (
    <Dialog open onOpenChange={(v) => !v && (done ? (onDone?.(), onClose()) : onClose())} size="md"
      title={done ? 'Payment complete' : o ? `Bill · ${orderWhere(o)} · #${o.orderNo}` : 'Bill'}
      description={!done && bill.data?.invoice ? `Invoice ${bill.data.invoice.invoiceNo}` : undefined}
      footer={done ? (
        <>
          <Button size="lg" onClick={() => openReceipt(orderId)}><Printer />Print receipt</Button>
          <Button variant="primary" size="lg" autoFocus onClick={() => { onDone?.(); onClose() }}>New order <kbd className="ml-1 rounded bg-white/20 px-1.5 text-xs">Enter</kbd></Button>
        </>
      ) : (
        <>
          <Button size="lg" onClick={() => openReceipt(orderId)} disabled={!bill.data}><Printer />Print bill</Button>
          <Button variant="primary" size="lg" disabled={!valid} loading={settle.isPending} onClick={() => settle.mutate()}>
            {remaining > 0 && sum > 0 ? `Record ${money(sum)} (part)` : `Confirm ${money(sum)}`}
          </Button>
        </>
      )}
    >
      {bill.isLoading && <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-24" /></div>}
      {bill.error && <p className="rounded-lg bg-danger-50 p-3 text-sm text-danger">{errorMessage(bill.error)}</p>}
      {done && (
        <div className="py-6 text-center">
          <CheckCircle2 className="mx-auto size-12 text-brand" />
          <p className="num mt-3 text-3xl font-semibold">{money(done.order.total)}</p>
          <p className="mt-1 text-sm text-ink-3">{done.order.payments?.map((p) => `${methodLabel(p.method)} ${money(p.amount)}`).join(' + ')}</p>
          {done.order.payments?.some((p) => p.changeGiven) && (
            <p className="mx-auto mt-5 w-fit rounded-xl bg-warn-50 px-5 py-3 text-lg font-semibold text-warn">
              Give change: {money(done.order.payments.reduce((s, p) => s + (p.changeGiven ?? 0), 0))}
            </p>
          )}
          <p className="mt-4 text-xs text-ink-3">Card and UPI are recorded as confirmed by the cashier; this app does not verify them with the bank.</p>
        </div>
      )}
      {o && !done && (
        <div className="space-y-5">
          <div className="rounded-xl bg-subtle p-4 text-sm">
            <Line label="Items" value={money(o.subtotal)} />
            {o.discountAmount > 0 && <Line label={`Discount${o.discountReason ? ` (${o.discountReason})` : ''}`} value={`− ${money(o.discountAmount)}`} />}
            {o.serviceCharge > 0 && <Line label="Service charge" value={money(o.serviceCharge)} />}
            {bill.data!.invoice && bill.data!.invoice.cgst > 0 && <><Line label="CGST" value={money(bill.data!.invoice.cgst)} /><Line label="SGST" value={money(bill.data!.invoice.sgst)} /></>}
            {bill.data!.invoice && bill.data!.invoice.otherTax > 0 && <Line label="Tax" value={money(bill.data!.invoice.otherTax)} />}
            {o.roundOff !== 0 && <Line label="Round off" value={money(o.roundOff)} />}
            {o.paidTotal > 0 && <Line label="Already paid" value={`− ${money(o.paidTotal)}`} />}
            <div className="mt-2 flex items-baseline justify-between border-t border-line pt-2">
              <span className="font-medium">To pay</span><span className="num text-2xl font-semibold">{money(due)}</span>
            </div>
          </div>

          {rows.map((r, i) => (
            <div key={i} className="space-y-3 rounded-xl border border-line p-3">
              <div className="flex items-center gap-2">
                <div className={cn('grid flex-1 gap-2', methods.length === 4 ? 'grid-cols-4' : 'grid-cols-3')}>
                  {methods.map(({ m, label, icon: Icon, key }) => (
                    <button key={m} onClick={() => setRow(i, { method: m })} className={cn('flex h-14 flex-col items-center justify-center rounded-lg border text-sm font-medium', r.method === m ? 'border-brand bg-brand-50 text-brand-700 ring-1 ring-brand' : 'border-line hover:border-line-strong')}>
                      <Icon className="size-5" />
                      <span>{label}{rows.length === 1 && <span className="ml-1 text-[10px] text-ink-3">{key}</span>}</span>
                    </button>
                  ))}
                </div>
                {rows.length > 1 && <Button variant="ghost" size="icon" aria-label="Remove payment" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 /></Button>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-ink-3">Amount
                  <Input className="num mt-1 h-11 text-base" inputMode="decimal" value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} />
                </label>
                {r.method === 'CASH' ? (
                  <label className="text-xs text-ink-3">Cash received
                    <Input className="num mt-1 h-11 text-base" inputMode="decimal" placeholder="Optional" value={r.tendered} onChange={(e) => setRow(i, { tendered: e.target.value })} />
                  </label>
                ) : (
                  <label className="text-xs text-ink-3">{r.method === 'UPI' ? 'UPI ref / UTR' : r.method === 'PLATFORM' ? 'Settlement note' : 'Card last 4 / slip'}
                    <Input className="mt-1 h-11" placeholder="Optional" value={r.reference} onChange={(e) => setRow(i, { reference: e.target.value })} />
                  </label>
                )}
              </div>
              {r.method === 'CASH' && (
                <div className="flex flex-wrap gap-2">
                  {quickCash.map((v) => (
                    <button key={v} onClick={() => setRow(i, { tendered: String(v) })} className="num h-10 rounded-lg border border-line px-3 text-sm font-medium hover:border-brand hover:bg-brand-50">{money(v)}</button>
                  ))}
                  {change > 0 && <span className="ml-auto self-center text-sm font-semibold text-warn">Change {money(change)}</span>}
                </div>
              )}
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Button size="sm" onClick={() => setRows([...rows, { method: 'UPI', amount: String(Math.max(0, remaining)), tendered: '', reference: '' }])} disabled={remaining <= 0}><Plus />Add payment</Button>
            <span className="text-ink-3">Split equally:</span>
            {[2, 3, 4].map((n) => <Button key={n} size="sm" variant="ghost" onClick={() => splitEqually(n)}>{n} ways</Button>)}
            {remaining !== 0 && <span className={cn('ml-auto font-medium', remaining < 0 ? 'text-danger' : 'text-warn')}>{remaining < 0 ? `Over by ${money(-remaining)}` : `${money(remaining)} left`}</span>}
          </div>
        </div>
      )}
    </Dialog>
  )
}

function Line({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between py-0.5 text-ink-2"><span>{label}</span><span className="num">{value}</span></div>
}
