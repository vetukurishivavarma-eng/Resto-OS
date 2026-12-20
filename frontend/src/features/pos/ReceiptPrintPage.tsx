import { useEffect, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { get, post } from '@/lib/api'
import { dateTime, money2 } from '@/lib/format'
import type { Receipt } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { ErrorState, Skeleton } from '@/components/ui/misc'
import { orderWhere } from '@/components/status'

/** 80 mm thermal-printer friendly receipt. Opens the print dialog automatically and counts reprints. */
export function ReceiptPrintPage() {
  const { orderId } = useParams()
  const r = useQuery({ queryKey: ['receipt', orderId], queryFn: () => get<Receipt>(`/api/orders/${orderId}/receipt`) })
  const printed = useRef(false)

  useEffect(() => {
    if (!r.data || printed.current) return
    printed.current = true
    post(`/api/orders/${orderId}/receipt/printed`).catch(() => {})
    const t = setTimeout(() => window.print(), 300)
    return () => clearTimeout(t)
  }, [r.data, orderId])

  if (r.error) return <ErrorState error={r.error} />
  if (!r.data) return <div className="mx-auto max-w-xs p-4"><Skeleton className="h-96" /></div>
  return (
    <div className="min-h-full bg-canvas py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[80mm] justify-end gap-2">
        <Button size="sm" onClick={() => window.close()}>Close</Button>
        <Button size="sm" variant="primary" onClick={() => window.print()}><Printer />Print</Button>
      </div>
      <ReceiptView receipt={r.data} />
    </div>
  )
}

export function ReceiptView({ receipt: rc }: { receipt: Receipt }) {
  const o = rc.order
  const inv = rc.invoice
  const items = o.items.filter((i) => !i.cancelled)
  const paid = o.status === 'COMPLETED'
  return (
    <article className="mx-auto w-[80mm] bg-white px-4 py-5 font-mono text-[12px] leading-[1.45] text-black shadow-card print:w-full print:px-1 print:shadow-none">
      <header className="text-center">
        <p className="text-[15px] font-bold">{rc.restaurantName}</p>
        {rc.legalName && <p>{rc.legalName}</p>}
        <p>{rc.outletName}</p>
        {rc.address && <p>{rc.address}</p>}
        {rc.phone && <p>Ph: {rc.phone}</p>}
        {inv?.gstin && <p>GSTIN: {inv.gstin}</p>}
        {rc.fssaiNo && <p>FSSAI: {rc.fssaiNo}</p>}
        {rc.header && <p className="mt-1 italic">{rc.header}</p>}
      </header>
      <Rule />
      <p className="text-center font-bold">{paid ? 'TAX INVOICE' : 'BILL (NOT PAID)'}</p>
      <div className="mt-1 flex justify-between"><span>{inv ? `No: ${inv.invoiceNo}` : `Order #${o.orderNo}`}</span><span>{dateTime(inv?.issuedAt ?? o.createdAt)}</span></div>
      <div className="flex justify-between"><span>{orderWhere(o)}</span><span>Order #{o.orderNo}</span></div>
      {o.customerName && <p>Customer: {o.customerName}{o.customerPhone ? ` (${o.customerPhone})` : ''}</p>}
      {inv && inv.printCount > 1 && <p className="text-center">** DUPLICATE COPY **</p>}
      <Rule />
      <div className="flex font-bold"><span className="flex-1">Item</span><span className="w-8 text-right">Qty</span><span className="w-16 text-right">Amount</span></div>
      {items.map((i) => (
        <div key={i.id} className="flex">
          <span className="flex-1 pr-1">{i.name}{i.variantName ? ` (${i.variantName})` : ''}{i.addonsLabel ? ` + ${i.addonsLabel}` : ''}</span>
          <span className="w-8 text-right">{i.quantity}</span>
          <span className="w-16 text-right">{money2(i.lineTotal).replace('₹', '')}</span>
        </div>
      ))}
      <Rule />
      <Line k="Sub total" v={o.subtotal} />
      {o.discountAmount > 0 && <Line k={`Discount${o.discountReason ? ` (${o.discountReason})` : ''}`} v={-o.discountAmount} />}
      {o.serviceCharge > 0 && <Line k="Service charge" v={o.serviceCharge} />}
      {inv ? (
        <>
          {inv.cgst > 0 && <Line k="CGST" v={inv.cgst} />}
          {inv.sgst > 0 && <Line k="SGST" v={inv.sgst} />}
          {inv.otherTax > 0 && <Line k="Tax" v={inv.otherTax} />}
        </>
      ) : <Line k="GST" v={o.taxTotal} />}
      {o.roundOff !== 0 && <Line k="Round off" v={o.roundOff} />}
      <div className="mt-1 flex justify-between border-t border-dashed border-black pt-1 text-[14px] font-bold"><span>TOTAL</span><span>{money2(o.total)}</span></div>
      {o.payments && o.payments.length > 0 && (
        <>
          <Rule />
          {o.payments.map((p) => <Line key={p.id} k={p.method === 'PLATFORM' ? `Paid on ${o.channel === 'SWIGGY' ? 'Swiggy' : 'Zomato'}` : `Paid by ${p.method}`} v={p.amount} />)}
          {o.payments.filter((p) => p.changeGiven).map((p) => <Line key={p.id + 'c'} k="Change" v={p.changeGiven!} />)}
        </>
      )}
      <Rule />
      <p className="text-center">{rc.footer ?? 'Thank you!'}</p>
    </article>
  )
}

const Rule = () => <div className="my-2 border-t border-dashed border-black" />
const Line = ({ k, v }: { k: string; v: number }) => (
  <div className="flex justify-between"><span>{k}</span><span>{v < 0 ? '-' : ''}{money2(Math.abs(v)).replace('₹', '')}</span></div>
)
