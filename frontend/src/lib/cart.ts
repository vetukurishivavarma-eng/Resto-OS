import type { MenuItem } from './types'
import { uid } from './format'

export interface CartLine {
  key: string
  item: MenuItem
  variantId?: string
  addOnIds: string[]
  quantity: number
  notes?: string
}

export const unitPrice = (l: Pick<CartLine, 'item' | 'variantId' | 'addOnIds'>) =>
  (l.item.variants.find((v) => v.id === l.variantId)?.price ?? l.item.price) +
  l.item.addOns.filter((a) => l.addOnIds.includes(a.id)).reduce((s, a) => s + a.price, 0)

export const lineDetail = (l: Pick<CartLine, 'item' | 'variantId' | 'addOnIds'>) =>
  [l.item.variants.find((v) => v.id === l.variantId)?.name, ...l.item.addOns.filter((a) => l.addOnIds.includes(a.id)).map((a) => '+ ' + a.name)]
    .filter(Boolean)
    .join(' ')

export const toLineReq = (l: CartLine) => ({ menuItemId: l.item.id, variantId: l.variantId ?? null, addOnIds: l.addOnIds, quantity: l.quantity, notes: l.notes || null })

export const needsOptions = (item: MenuItem) => item.variants.length > 0 || item.addOns.length > 0

/** Adds a line, merging with an identical one (same dish, size, add-ons, no notes). */
export function addLine(lines: CartLine[], next: Omit<CartLine, 'key'>): CartLine[] {
  const same = lines.find(
    (l) => l.item.id === next.item.id && l.variantId === next.variantId && !l.notes && !next.notes &&
      l.addOnIds.length === next.addOnIds.length && l.addOnIds.every((a) => next.addOnIds.includes(a)),
  )
  if (same) return lines.map((l) => (l === same ? { ...l, quantity: Math.min(99, l.quantity + next.quantity) } : l))
  return [...lines, { ...next, key: uid() }]
}

export const cartPreviewLines = (lines: CartLine[]) =>
  lines.map((l) => ({ unitPrice: unitPrice(l), quantity: l.quantity, taxRatePct: l.item.taxRatePct, inclusive: l.item.taxInclusive }))
