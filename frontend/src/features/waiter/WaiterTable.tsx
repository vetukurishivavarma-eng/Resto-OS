import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { ArrowLeft, ArrowRightLeft, ChefHat, HandPlatter, Minus, Plus, Receipt, Search, Trash2, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { del, post, errorMessage } from '@/lib/api'
import { can, useAuth } from '@/lib/auth'
import { addLine, cartPreviewLines, lineDetail, needsOptions, toLineReq, unitPrice, type CartLine } from '@/lib/cart'
import { money, uid } from '@/lib/format'
import { previewBill } from '@/lib/bill'
import { useCurrentOutlet, useFloor, useMenu, useOrder } from '@/lib/queries'
import type { MenuItem, Order } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input, Switch } from '@/components/ui/form'
import { EmptyState, ErrorState, FoodMark, Skeleton } from '@/components/ui/misc'
import { ItemOptionsDialog } from '@/components/ItemOptionsDialog'
import { KitchenBadge, OrderStatusBadge } from '@/components/status'
import { OfflineBanner } from '@/components/Shell'
import { ReasonDialog } from '@/components/ReasonDialog'

const NO_LINES: CartLine[] = []

/** Draft lines per table, kept on the device so a refresh or a dropped call loses nothing. */
const useDrafts = create<{
  drafts: Record<string, { lines: CartLine[]; requestId: string }>
  setLines: (t: string, lines: CartLine[]) => void
  clear: (t: string) => void
}>()(persist((set, get) => ({
  drafts: {},
  setLines: (t, lines) => set({ drafts: { ...get().drafts, [t]: { lines, requestId: get().drafts[t]?.requestId || uid() } } }),
  clear: (t) => { const d = { ...get().drafts }; delete d[t]; set({ drafts: d }) },
}), { name: 'ros-waiter-drafts' }))

export function WaiterTable() {
  const { tableId = '' } = useParams()
  const floor = useFloor()
  const table = floor.data?.find((t) => t.id === tableId)
  const order = useOrder(table?.orderId)
  const draft = useDrafts((s) => s.drafts[tableId])
  const [mode, setMode] = useState<'order' | 'menu'>()

  if (floor.error) return <ErrorState error={floor.error} onRetry={() => floor.refetch()} />
  if (floor.isLoading || (table?.orderId && order.isLoading)) return <div className="space-y-3 p-4"><Skeleton className="h-12" /><Skeleton className="h-64" /></div>
  if (!table) return <EmptyState title="Table not found" action={<Button asChild><Link to="/waiter">Back to tables</Link></Button>} />

  const showMenu = mode === 'menu' || (!mode && (!table.orderId || (draft?.lines.length ?? 0) > 0))
  return showMenu
    ? <MenuMode tableId={tableId} label={table.label} order={order.data} onBack={() => (order.data ? setMode('order') : history.back())} onSent={() => setMode('order')} />
    : order.data ? <OrderMode order={order.data} onAdd={() => setMode('menu')} /> : null
}

// ---------------------------------------------------------------- running order

function OrderMode({ order: o, onAdd }: { order: Order; onAdd: () => void }) {
  const me = useAuth((s) => s.me)
  const qc = useQueryClient()
  const nav = useNavigate()
  const [removing, setRemoving] = useState<string>()
  const [moving, setMoving] = useState(false)
  const floor = useFloor()
  const refresh = () => { qc.invalidateQueries({ queryKey: ['order', o.id] }); qc.invalidateQueries({ queryKey: ['floor'] }) }
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) => post<Order>(`/api/orders/${o.id}${path}`, body),
    onSuccess: (_, v) => {
      refresh()
      setMoving(false)
      if (v.path === '/request-bill') toast.success('Cashier has been told')
      if (v.path === '/served') toast.success('Marked as served')
      if (v.path === '/transfer') { toast.success('Table changed'); nav('/waiter') }
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: ({ itemId, reason }: { itemId: string; reason?: string }) => del<Order>(`/api/orders/${o.id}/items/${itemId}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`),
    onSuccess: () => { refresh(); setRemoving(undefined) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const live = o.items.filter((i) => !i.cancelled)
  const ready = o.tickets.some((t) => t.status === 'READY')
  const unsent = live.filter((i) => !i.sentToKitchen).length
  const removingItem = o.items.find((i) => i.id === removing)

  return (
    <div className="flex h-full flex-col bg-canvas">
      <Top title={`Table ${o.tableLabel}`} sub={`Order #${o.orderNo}${o.guests ? ` · ${o.guests} guests` : ''}`} right={<OrderStatusBadge status={o.status} />} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-xl space-y-3 p-4">
          {ready && (
            <Button size="xl" variant="primary" className="w-full bg-warn hover:bg-warn/90" loading={act.isPending} onClick={() => act.mutate({ path: '/served' })}>
              <HandPlatter />Food ready · tap when served
            </Button>
          )}
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
            {live.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-3">
                <span className="num w-7 text-base font-semibold">{i.quantity}×</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-medium leading-snug">{i.name}{i.variantName ? ` (${i.variantName})` : ''}</p>
                  {(i.addonsLabel || i.notes) && <p className="text-xs text-ink-3">{[i.addonsLabel && `+ ${i.addonsLabel}`, i.notes && `“${i.notes}”`].filter(Boolean).join(' · ')}</p>}
                </div>
                <KitchenBadge status={i.kitchenStatus} />
                {(!i.sentToKitchen || can(me, 'ORDER_ITEM_REMOVE')) && !o.invoiceNo && (
                  <Button variant="ghost" size="iconSm" aria-label={`Remove ${i.name}`} onClick={() => (i.sentToKitchen ? setRemoving(i.id) : remove.mutate({ itemId: i.id }))}><Trash2 /></Button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex items-baseline justify-between px-1">
            <span className="text-sm text-ink-3">Bill so far (incl. GST)</span>
            <span className="num text-xl font-semibold">{money(o.total)}</span>
          </div>
          {o.billRequested && <p className="rounded-lg bg-info-50 px-3 py-2 text-sm font-medium text-info">Bill requested. The cashier will settle it.</p>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-line bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button size="xl" variant="primary" className="col-span-2" onClick={onAdd}><Plus />Add items</Button>
        {unsent > 0 && <Button size="lg" variant="subtle" className="col-span-2" loading={act.isPending} onClick={() => act.mutate({ path: '/kot', body: {} })}><ChefHat />Send {unsent} waiting item(s)</Button>}
        <Button size="lg" disabled={o.billRequested} loading={act.isPending && act.variables?.path === '/request-bill'} onClick={() => act.mutate({ path: '/request-bill' })}><Receipt />{o.billRequested ? 'Bill asked' : 'Ask for bill'}</Button>
        {can(me, 'TABLE_TRANSFER') ? <Button size="lg" onClick={() => setMoving(true)}><ArrowRightLeft />Move table</Button> : <Button size="lg" asChild><Link to="/waiter">All tables</Link></Button>}
      </div>

      {removingItem && (
        <ReasonDialog title={`Remove ${removingItem.name}?`} description="The kitchen will see it struck off." danger confirmLabel="Remove" loading={remove.isPending}
          suggestions={['Customer changed mind', 'Out of stock', 'Wrong item']} onClose={() => setRemoving(undefined)} onConfirm={(reason) => remove.mutate({ itemId: removingItem.id, reason })} />
      )}
      {moving && (
        <Dialog open onOpenChange={setMoving} title={`Move table ${o.tableLabel} to…`} size="sm">
          <div className="grid grid-cols-4 gap-2">
            {floor.data?.filter((t) => t.state === 'FREE').map((t) => (
              <button key={t.id} onClick={() => act.mutate({ path: '/transfer', body: { tableId: t.id } })} className="h-14 rounded-lg border border-line text-base font-semibold hover:border-brand hover:bg-brand-50">{t.label}</button>
            ))}
          </div>
        </Dialog>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- add items

function MenuMode({ tableId, label, order, onBack, onSent }: { tableId: string; label: string; order?: Order; onBack: () => void; onSent: () => void }) {
  const menu = useMenu()
  const outlet = useCurrentOutlet()
  const qc = useQueryClient()
  const draft = useDrafts((s) => s.drafts[tableId]) // select the stored object; never build a new one in a selector
  const lines = draft?.lines ?? NO_LINES
  const requestId = draft?.requestId ?? ''
  const setLines = useDrafts((s) => s.setLines)
  const clear = useDrafts((s) => s.clear)
  const [category, setCategory] = useState<string>()
  const [q, setQ] = useState('')
  const [options, setOptions] = useState<{ item: MenuItem; edit?: CartLine } | null>(null)
  const [review, setReview] = useState(false)
  const [guests, setGuests] = useState<number>()
  const [rush, setRush] = useState(false)

  const cats = menu.data?.categories ?? []
  const activeCat = category ?? cats[0]?.id
  const items = useMemo(() => {
    const all = menu.data?.items ?? []
    const term = q.trim().toLowerCase()
    return term ? all.filter((i) => i.name.toLowerCase().includes(term)) : all.filter((i) => i.categoryId === activeCat)
  }, [menu.data, q, activeCat])

  const count = lines.reduce((s, l) => s + l.quantity, 0)
  const preview = previewBill(cartPreviewLines(lines), outlet?.serviceChargePct ?? 0, outlet?.roundOff ?? true)
  const qtyOf = (id: string) => lines.filter((l) => l.item.id === id).reduce((s, l) => s + l.quantity, 0)

  const quickAdd = (item: MenuItem) => {
    if (!item.available) return toast.error(`${item.name} is sold out`)
    if (needsOptions(item)) setOptions({ item })
    else setLines(tableId, addLine(lines, { item, addOnIds: [], quantity: 1 }))
  }
  const quickRemove = (item: MenuItem) => {
    const last = [...lines].reverse().find((l) => l.item.id === item.id)
    if (!last) return
    setLines(tableId, last.quantity > 1 ? lines.map((l) => (l === last ? { ...l, quantity: l.quantity - 1 } : l)) : lines.filter((l) => l !== last))
  }

  const send = useMutation({
    mutationFn: () => order
      ? post<Order>(`/api/orders/${order.id}/items`, { items: lines.map(toLineReq), sendToKitchen: true, priority: rush })
      : post<Order>('/api/orders', { type: 'DINE_IN', tableId, guests: guests ?? null, items: lines.map(toLineReq), sendToKitchen: true, priority: rush }, { 'Idempotency-Key': requestId }),
    onSuccess: (o) => {
      clear(tableId)
      setReview(false)
      qc.setQueryData(['order', o.id], o)
      qc.invalidateQueries({ queryKey: ['floor'] })
      toast.success(`Sent to kitchen · Table ${label}`)
      onSent()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <div className="flex h-full flex-col bg-canvas">
      <Top title={order ? `Add to Table ${label}` : `New order · Table ${label}`} onBack={onBack} />
      <OfflineBanner />
      <div className="space-y-2 border-b border-line bg-surface px-3 pt-3 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes" className="h-11 pl-9 text-base" />
        </div>
        {!q && (
          <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1">
            {cats.map((c) => (
              <button key={c.id} onClick={() => setCategory(c.id)} className={cn('h-10 shrink-0 rounded-full px-4 text-sm font-medium', activeCat === c.id ? 'bg-ink text-white' : 'bg-ink/5 text-ink-2')}>{c.name}</button>
            ))}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-28">
        {menu.isLoading ? <div className="space-y-2 p-3">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div> : items.length === 0 ? (
          <EmptyState icon={<Search />} title="Nothing here" />
        ) : (
          <ul className="divide-y divide-line bg-surface">
            {items.map((i) => {
              const n = qtyOf(i.id)
              return (
                <li key={i.id} className={cn('flex min-h-16 items-center gap-3 px-4 py-2', !i.available && 'opacity-50')}>
                  <button className="flex min-w-0 flex-1 items-start gap-2.5 py-1 text-left" onClick={() => quickAdd(i)} disabled={!i.available}>
                    <FoodMark type={i.foodType} className="mt-1" />
                    <span className="min-w-0">
                      <span className="block text-[15px] font-medium leading-snug">{i.name}</span>
                      <span className="num block text-sm text-ink-3">{money(i.variants[0]?.price ?? i.price)}{i.variants.length > 1 ? ' +' : ''}{!i.available ? ' · Sold out' : needsOptions(i) ? ' · options' : ''}</span>
                    </span>
                  </button>
                  {n > 0 && !needsOptions(i) ? (
                    <div className="flex items-center rounded-lg bg-brand text-white">
                      <button aria-label="Less" className="flex size-11 items-center justify-center" onClick={() => quickRemove(i)}><Minus className="size-4" /></button>
                      <span className="num w-6 text-center font-semibold">{n}</span>
                      <button aria-label="More" className="flex size-11 items-center justify-center" onClick={() => quickAdd(i)}><Plus className="size-4" /></button>
                    </div>
                  ) : (
                    <Button size="lg" variant={n > 0 ? 'primary' : 'secondary'} disabled={!i.available} onClick={() => quickAdd(i)} className="w-[88px]">
                      {n > 0 ? `${n} added` : <><Plus />Add</>}
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button size="xl" variant="primary" className="w-full justify-between" onClick={() => setReview(true)}>
            <span>{count} item{count === 1 ? '' : 's'} · {money(preview.total)}</span>
            <span className="flex items-center gap-2">Review & send <ChefHat /></span>
          </Button>
        </div>
      )}

      <Dialog open={review} onOpenChange={setReview} title={`Send to kitchen · Table ${label}`}
        footer={<Button size="xl" variant="primary" className="w-full" loading={send.isPending} onClick={() => send.mutate()}><ChefHat />Send {count} item{count === 1 ? '' : 's'} to kitchen</Button>}>
        <div className="space-y-4">
          <ul className="divide-y divide-line">
            {lines.map((l) => (
              <li key={l.key} className="flex items-center gap-3 py-2.5">
                <button className="min-w-0 flex-1 text-left" onClick={() => { setReview(false); setOptions({ item: l.item, edit: l }) }}>
                  <p className="text-[15px] font-medium">{l.item.name}</p>
                  <p className="text-xs text-ink-3">{[lineDetail(l), l.notes && `“${l.notes}”`].filter(Boolean).join(' · ') || 'Tap to add a note'}</p>
                </button>
                <div className="flex items-center rounded-lg border border-line">
                  <button aria-label="Less" className="flex size-10 items-center justify-center" onClick={() => setLines(tableId, l.quantity > 1 ? lines.map((x) => (x.key === l.key ? { ...x, quantity: x.quantity - 1 } : x)) : lines.filter((x) => x.key !== l.key))}>{l.quantity > 1 ? <Minus className="size-4" /> : <Trash2 className="size-4" />}</button>
                  <span className="num w-6 text-center font-semibold">{l.quantity}</span>
                  <button aria-label="More" className="flex size-10 items-center justify-center" onClick={() => setLines(tableId, lines.map((x) => (x.key === l.key ? { ...x, quantity: Math.min(99, x.quantity + 1) } : x)))}><Plus className="size-4" /></button>
                </div>
                <span className="num w-16 text-right text-sm">{money(unitPrice(l) * l.quantity)}</span>
              </li>
            ))}
          </ul>
          {!order && (
            <div>
              <p className="mb-2 text-sm font-medium">Guests <span className="font-normal text-ink-3">(optional)</span></p>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                  <button key={n} onClick={() => setGuests(guests === n ? undefined : n)} className={cn('num size-11 rounded-lg border text-sm font-semibold', guests === n ? 'border-brand bg-brand text-white' : 'border-line')}>{n}</button>
                ))}
              </div>
            </div>
          )}
          <Switch checked={rush} onChange={setRush} label={<span className="flex items-center gap-1.5"><Zap className="size-4 text-warn" />Rush: kitchen sees it first</span>} />
        </div>
      </Dialog>

      <ItemOptionsDialog item={options?.item ?? null} initial={options?.edit} onClose={() => setOptions(null)}
        onConfirm={(line) => {
          setLines(tableId, options?.edit ? lines.map((l) => (l.key === options.edit!.key ? { ...l, ...line } : l)) : addLine(lines, line))
          setOptions(null)
        }} />
    </div>
  )
}

function Top({ title, sub, right, onBack }: { title: string; sub?: string; right?: React.ReactNode; onBack?: () => void }) {
  const nav = useNavigate()
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-2">
      <Button variant="ghost" size="icon" aria-label="Back" onClick={() => (onBack ? onBack() : nav('/waiter'))}><ArrowLeft /></Button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold">{title}</p>
        {sub && <p className="truncate text-xs text-ink-3">{sub}</p>}
      </div>
      {right}
      <Button variant="ghost" size="sm" onClick={() => nav('/waiter')}>Tables</Button>
    </header>
  )
}
