import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { FoodMark, Stepper } from '@/components/ui/misc'
import { Input } from '@/components/ui/form'
import { cn } from '@/lib/utils'
import { money } from '@/lib/format'
import { unitPrice, type CartLine } from '@/lib/cart'
import type { MenuItem } from '@/lib/types'

export const QUICK_NOTES = ['Less spicy', 'Extra spicy', 'No onion', 'No garlic', 'Jain', 'Parcel']

/** Choose size, add-ons, quantity and a note with taps; typing is optional. */
export function ItemOptionsDialog({ item, initial, onClose, onConfirm }: {
  item: MenuItem | null
  initial?: Partial<CartLine>
  onClose: () => void
  onConfirm: (line: Omit<CartLine, 'key'>) => void
}) {
  const [variantId, setVariantId] = useState<string>()
  const [addOnIds, setAddOnIds] = useState<string[]>([])
  const [quantity, setQuantity] = useState(1)
  const [notes, setNotes] = useState('')

  useEffect(() => {
    if (!item) return
    setVariantId(initial?.variantId ?? item.variants[0]?.id)
    setAddOnIds(initial?.addOnIds ?? [])
    setQuantity(initial?.quantity ?? 1)
    setNotes(initial?.notes ?? '')
  }, [item, initial])

  if (!item) return null
  const price = unitPrice({ item, variantId, addOnIds })
  const toggleNote = (n: string) => setNotes((cur) => {
    const parts = cur.split(',').map((s) => s.trim()).filter(Boolean)
    return (parts.includes(n) ? parts.filter((p) => p !== n) : [...parts, n]).join(', ')
  })

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={<span className="flex items-center gap-2"><FoodMark type={item.foodType} />{item.name}</span>}
      description={item.description}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Stepper value={quantity} onChange={setQuantity} size="lg" />
          <Button variant="primary" size="xl" className="flex-1" onClick={() => onConfirm({ item, variantId, addOnIds, quantity, notes: notes.trim() || undefined })}>
            {initial ? 'Update' : 'Add'} · {money(price * quantity)}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {item.variants.length > 0 && (
          <section>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-3">Size</h4>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {item.variants.map((v) => (
                <button key={v.id} onClick={() => setVariantId(v.id)} className={cn('flex h-14 flex-col items-start justify-center rounded-lg border px-3 text-left transition-colors', variantId === v.id ? 'border-brand bg-brand-50 ring-1 ring-brand' : 'border-line hover:border-line-strong')}>
                  <span className="text-sm font-medium">{v.name}</span>
                  <span className="num text-xs text-ink-3">{money(v.price)}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        {item.addOns.length > 0 && (
          <section>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-3">Add-ons</h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {item.addOns.map((a) => {
                const on = addOnIds.includes(a.id)
                return (
                  <button key={a.id} onClick={() => setAddOnIds(on ? addOnIds.filter((x) => x !== a.id) : [...addOnIds, a.id])} className={cn('flex h-12 items-center justify-between rounded-lg border px-3 text-sm transition-colors', on ? 'border-brand bg-brand-50' : 'border-line hover:border-line-strong')}>
                    <span className="flex items-center gap-2">
                      <span className={cn('flex size-5 items-center justify-center rounded border', on ? 'border-brand bg-brand text-white' : 'border-line-strong')}>{on && <Check className="size-3.5" />}</span>
                      {a.name}
                    </span>
                    <span className="num text-ink-3">+{money(a.price)}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )}
        <section>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-3">Note for kitchen</h4>
          <div className="mb-2 flex flex-wrap gap-2">
            {QUICK_NOTES.map((n) => {
              const on = notes.split(',').map((s) => s.trim()).includes(n)
              return (
                <button key={n} onClick={() => toggleNote(n)} className={cn('h-9 rounded-full border px-3 text-sm', on ? 'border-brand bg-brand-50 text-brand-700' : 'border-line text-ink-2 hover:border-line-strong')}>{n}</button>
              )
            })}
          </div>
          <Input placeholder="Anything else? (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} />
        </section>
      </div>
    </Dialog>
  )
}
