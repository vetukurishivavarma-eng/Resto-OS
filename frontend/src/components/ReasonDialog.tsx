import { useState, type ReactNode } from 'react'
import { Dialog } from './ui/dialog'
import { Button } from './ui/button'
import { Input } from './ui/form'
import { cn } from '@/lib/utils'

/** Ask for a short reason with one-tap suggestions (cancellations, removals). */
export function ReasonDialog({ title, description, suggestions, confirmLabel, danger, onConfirm, onClose, loading, children }: {
  title: string; description?: string; suggestions: string[]; confirmLabel: string; danger?: boolean
  onConfirm: (reason: string) => void; onClose: () => void; loading?: boolean; children?: ReactNode
}) {
  const [reason, setReason] = useState('')
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={title} description={description} size="sm"
      footer={<><Button onClick={onClose}>Go back</Button><Button variant={danger ? 'danger' : 'primary'} disabled={!reason.trim()} loading={loading} onClick={() => onConfirm(reason.trim())}>{confirmLabel}</Button></>}>
      <div className="space-y-3">
        {children}
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button key={s} onClick={() => setReason(s)} className={cn('h-9 rounded-full border px-3 text-sm', reason === s ? 'border-brand bg-brand-50 text-brand-700' : 'border-line text-ink-2 hover:border-line-strong')}>{s}</button>
          ))}
        </div>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Or type a reason" maxLength={200} />
      </div>
    </Dialog>
  )
}
