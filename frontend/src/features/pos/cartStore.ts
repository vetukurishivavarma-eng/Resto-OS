import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { addLine, type CartLine } from '@/lib/cart'
import { uid } from '@/lib/format'
import type { OrderType } from '@/lib/types'

interface PosCart {
  lines: CartLine[]
  type: OrderType
  tableId?: string
  customerName: string
  customerPhone: string
  /** Set when adding items to an order that already exists (e.g. a running table). */
  targetOrderId?: string
  targetLabel?: string
  /** Reused on retry so a lost response never creates the order twice. */
  requestId: string
  add: (l: Omit<CartLine, 'key'>) => void
  update: (key: string, patch: Partial<CartLine>) => void
  remove: (key: string) => void
  set: (patch: Partial<PosCart>) => void
  reset: (keepType?: boolean) => void
}

export const usePosCart = create<PosCart>()(
  persist(
    (set, get) => ({
      lines: [],
      type: 'TAKEAWAY',
      customerName: '',
      customerPhone: '',
      requestId: uid(),
      add: (l) => set({ lines: addLine(get().lines, l) }),
      update: (key, patch) => set({ lines: get().lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }),
      remove: (key) => set({ lines: get().lines.filter((l) => l.key !== key) }),
      set: (patch) => set(patch),
      reset: (keepType = true) =>
        set({ lines: [], tableId: undefined, customerName: '', customerPhone: '', targetOrderId: undefined, targetLabel: undefined, requestId: uid(), ...(keepType ? {} : { type: 'TAKEAWAY' }) }),
    }),
    { name: 'ros-pos-cart' },
  ),
)
