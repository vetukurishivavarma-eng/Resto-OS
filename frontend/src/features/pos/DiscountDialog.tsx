import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { post, errorMessage } from '@/lib/api'
import { money } from '@/lib/format'
import type { Order } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Dialog } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input, Segmented } from '@/components/ui/form'

const REASONS = ['Regular customer', 'Food complaint', 'Staff meal', "Owner's guest", 'Festival offer']

export function DiscountDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const qc = useQueryClient()
  const [type, setType] = useState<'PERCENT' | 'FLAT'>(order.discountType ?? 'PERCENT')
  const [value, setValue] = useState(order.discountValue ? String(order.discountValue) : '')
  const [reason, setReason] = useState(order.discountReason ?? '')
  const v = Number(value) || 0
  const preview = type === 'PERCENT' ? (order.subtotal * Math.min(v, 100)) / 100 : Math.min(v, order.subtotal)

  const save = useMutation({
    mutationFn: (remove: boolean) => post<Order>(`/api/orders/${order.id}/discount`, remove ? { type: null, value: 0 } : { type, value: v, reason }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['order', order.id] }); qc.invalidateQueries({ queryKey: ['orders'] }); toast.success('Discount updated'); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Discount" description="Recorded in the audit log with your name." size="sm"
      footer={<>
        {order.discountAmount > 0 && <Button variant="dangerOutline" onClick={() => save.mutate(true)} loading={save.isPending}>Remove</Button>}
        <Button variant="primary" disabled={v <= 0 || !reason.trim() || (type === 'PERCENT' && v > 100)} onClick={() => save.mutate(false)} loading={save.isPending}>Apply {money(preview)} off</Button>
      </>}>
      <div className="space-y-4">
        <Segmented value={type} onChange={setType} className="w-full" options={[{ value: 'PERCENT', label: 'Percent %' }, { value: 'FLAT', label: 'Amount ₹' }]} />
        <div className="flex flex-wrap gap-2">
          {(type === 'PERCENT' ? [5, 10, 15, 20] : [50, 100, 200]).map((n) => (
            <button key={n} onClick={() => setValue(String(n))} className={cn('num h-10 min-w-14 rounded-lg border px-3 text-sm font-medium', v === n ? 'border-brand bg-brand-50 text-brand-700' : 'border-line hover:border-line-strong')}>{type === 'PERCENT' ? `${n}%` : money(n)}</button>
          ))}
          <Input aria-label="Discount value" className="num w-24" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Reason</p>
          <div className="mb-2 flex flex-wrap gap-2">
            {REASONS.map((r) => <button key={r} onClick={() => setReason(r)} className={cn('h-9 rounded-full border px-3 text-sm', reason === r ? 'border-brand bg-brand-50 text-brand-700' : 'border-line text-ink-2')}>{r}</button>)}
          </div>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Or type a reason" maxLength={200} />
        </div>
      </div>
    </Dialog>
  )
}
