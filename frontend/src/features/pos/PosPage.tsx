import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChefHat, Minus, Plus, Search, ShoppingBag, StickyNote, Trash2, UtensilsCrossed, X } from 'lucide-react'
import { toast } from 'sonner'
import { get, post, errorMessage, ApiError } from '@/lib/api'
import { can, useAuth } from '@/lib/auth'
import { money } from '@/lib/format'
import { previewBill } from '@/lib/bill'
import { cartPreviewLines, lineDetail, needsOptions, toLineReq, unitPrice, type CartLine } from '@/lib/cart'
import { useCurrentOutlet, useFloor, useMenu, useOpenOrders } from '@/lib/queries'
import type { Channel, Customer, MenuItem, Order, OrderType } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input, Segmented } from '@/components/ui/form'
import { EmptyState, ErrorState, FoodMark, Skeleton } from '@/components/ui/misc'
import { OfflineBanner, OutletPicker, StaffBar } from '@/components/Shell'
import { ItemOptionsDialog } from '@/components/ItemOptionsDialog'
import { OrderStatusBadge, orderWhere } from '@/components/status'
import { usePosCart } from './cartStore'
import { PaymentDialog } from './PaymentDialog'
import { OrderPanel } from './OrderPanel'
import { HistoryView } from '../owner/OrdersPage'
import { DayCloseReport } from '../owner/ReportsPage'

type Tab = 'new' | 'running' | 'history' | 'day'

export function PosPage() {
  const me = useAuth((s) => s.me)!
  const [tab, setTab] = useState<Tab>('new')
  const running = useOpenOrders()
  const cart = usePosCart()

  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'new', label: cart.targetOrderId ? `Adding to ${cart.targetLabel}` : 'New order', show: true },
    { id: 'running', label: `Running${running.data ? ` (${running.data.length})` : ''}`, show: true },
    { id: 'history', label: 'History', show: can(me, 'ORDER_VIEW_ALL') },
    { id: 'day', label: 'Day close', show: can(me, 'BILL_SETTLE') || can(me, 'REPORTS_VIEW') },
  ]

  return (
    <div className="flex h-full flex-col">
      <StaffBar title={<><span>Counter</span><OutletPicker className="w-auto max-w-48" /></>}>
        <nav className="hidden items-center gap-1 lg:flex">
          {tabs.filter((t) => t.show).map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className={cn('h-9 rounded-lg px-3 text-sm font-medium', tab === t.id ? 'bg-ink text-white' : 'text-ink-2 hover:bg-ink/5')}>{t.label}</button>
          ))}
        </nav>
      </StaffBar>
      <OfflineBanner />
      <nav className="flex gap-1 overflow-x-auto border-b border-line bg-surface px-2 py-1.5 lg:hidden">
        {tabs.filter((t) => t.show).map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={cn('h-9 shrink-0 rounded-lg px-3 text-sm font-medium', tab === t.id ? 'bg-ink text-white' : 'text-ink-2')}>{t.label}</button>
        ))}
      </nav>
      <div className="min-h-0 flex-1">
        {tab === 'new' && <NewOrder />}
        {tab === 'running' && <Running orders={running.data} loading={running.isLoading} error={running.error} onAddItems={(o) => {
          cart.reset()
          cart.set({ targetOrderId: o.id, targetLabel: orderWhere(o), type: o.orderType, tableId: o.tableId, channel: o.channel })
          setTab('new')
        }} />}
        {tab === 'history' && <div className="h-full overflow-y-auto p-4 sm:p-6"><HistoryView /></div>}
        {tab === 'day' && <div className="h-full overflow-y-auto p-4 sm:p-6"><DayCloseReport /></div>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- new order

function NewOrder() {
  const menu = useMenu()
  const cart = usePosCart()
  const [category, setCategory] = useState<string>('all')
  const [q, setQ] = useState('')
  const [options, setOptions] = useState<{ item: MenuItem; edit?: CartLine } | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  const search = useRef<HTMLInputElement>(null)

  const items = useMemo(() => {
    const all = menu.data?.items ?? []
    const term = q.trim().toLowerCase()
    if (term) return all.filter((i) => i.name.toLowerCase().includes(term) || i.shortCode?.toLowerCase() === term)
    return category === 'all' ? all : all.filter((i) => i.categoryId === category)
  }, [menu.data, category, q])

  const tap = (item: MenuItem) => {
    if (!item.available) return toast.error(`${item.name} is sold out`)
    if (needsOptions(item)) setOptions({ item })
    else { cart.add({ item, addOnIds: [], quantity: 1 }); setQ('') }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA'
      if (e.key === '/' && !typing) { e.preventDefault(); search.current?.focus() }
      if (e.key === 'Escape' && document.activeElement === search.current) { setQ(''); search.current?.blur() }
      if (e.key === 'Enter' && document.activeElement === search.current && items[0]) { e.preventDefault(); tap(items[0]) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (menu.error) return <ErrorState error={menu.error} onRetry={() => menu.refetch()} />
  const count = cart.lines.reduce((s, l) => s + l.quantity, 0)

  return (
    <div className="flex h-full">
      {/* categories */}
      <aside className="hidden w-48 shrink-0 overflow-y-auto border-r border-line bg-surface p-2 md:block">
        {[{ id: 'all', name: 'All dishes' }, ...(menu.data?.categories ?? [])].map((c) => (
          <button key={c.id} onClick={() => { setCategory(c.id); setQ('') }}
            className={cn('mb-1 flex h-12 w-full items-center rounded-lg px-3 text-left text-[15px] font-medium transition-colors', category === c.id && !q ? 'bg-brand text-white' : 'text-ink-2 hover:bg-ink/5')}>
            {c.name}
          </button>
        ))}
      </aside>

      {/* dishes */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="space-y-2 border-b border-line bg-canvas p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
            <Input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes or code" className="h-11 pl-9 text-base" />
            <kbd className="absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-line bg-subtle px-1.5 text-xs text-ink-3 sm:block">/</kbd>
          </div>
          <div className="flex gap-2 overflow-x-auto md:hidden">
            {[{ id: 'all', name: 'All' }, ...(menu.data?.categories ?? [])].map((c) => (
              <button key={c.id} onClick={() => { setCategory(c.id); setQ('') }} className={cn('h-9 shrink-0 rounded-full border px-3 text-sm font-medium', category === c.id ? 'border-brand bg-brand text-white' : 'border-line bg-surface text-ink-2')}>{c.name}</button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-24 md:pb-3">
          {menu.isLoading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
          ) : items.length === 0 ? (
            <EmptyState icon={<Search />} title={q ? `No dish matches “${q}”` : 'No dishes in this category'} body={q ? 'Try a shorter word.' : 'Add dishes from the Menu page.'} />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {items.map((i) => <DishCard key={i.id} item={i} qty={cart.lines.filter((l) => l.item.id === i.id).reduce((s, l) => s + l.quantity, 0)} onTap={() => tap(i)} />)}
            </div>
          )}
        </div>
      </section>

      {/* cart: side panel on wide screens, sheet on tablets/phones */}
      <aside className="hidden w-[380px] shrink-0 border-l border-line bg-surface lg:flex lg:flex-col"><Cart onEdit={(l) => setOptions({ item: l.item, edit: l })} /></aside>
      <div className="fixed inset-x-3 bottom-3 z-20 lg:hidden">
        <Button variant="primary" size="xl" className="w-full justify-between" onClick={() => setCartOpen(true)} disabled={count === 0 && !cart.targetOrderId}>
          <span className="flex items-center gap-2"><ShoppingBag />{count} item{count === 1 ? '' : 's'}</span>
          <span>View order</span>
        </Button>
      </div>
      <Dialog open={cartOpen} onOpenChange={setCartOpen} title="Current order" size="md">
        <div className="-mx-5 -my-4 flex h-[70dvh] flex-col"><Cart onEdit={(l) => setOptions({ item: l.item, edit: l })} onDone={() => setCartOpen(false)} /></div>
      </Dialog>

      <ItemOptionsDialog item={options?.item ?? null} initial={options?.edit} onClose={() => setOptions(null)}
        onConfirm={(line) => { if (options?.edit) cart.update(options.edit.key, line); else cart.add(line); setOptions(null); setQ('') }} />
    </div>
  )
}

function DishCard({ item, qty, onTap }: { item: MenuItem; qty: number; onTap: () => void }) {
  return (
    <button onClick={onTap} disabled={!item.available}
      className={cn('group relative flex min-h-28 flex-col overflow-hidden rounded-xl border bg-surface text-left shadow-card transition-all active:scale-[0.98]',
        qty > 0 ? 'border-brand ring-1 ring-brand' : 'border-line hover:border-line-strong', !item.available && 'opacity-50')}>
      {item.imageUrl ? <img src={item.imageUrl} alt="" className="h-20 w-full object-cover" loading="lazy" /> : null}
      <div className="flex flex-1 flex-col p-3">
        <div className="flex items-start gap-2">
          <FoodMark type={item.foodType} className="mt-0.5" />
          <span className="line-clamp-2 text-[15px] font-medium leading-snug">{item.name}</span>
        </div>
        <div className="mt-auto flex items-end justify-between pt-2">
          <span className="num text-sm font-semibold text-ink-2">{money(item.variants[0]?.price ?? item.price)}{item.variants.length > 1 ? '+' : ''}</span>
          {!item.available ? <span className="text-xs font-medium text-danger">Sold out</span>
            : needsOptions(item) ? <span className="text-[11px] text-ink-3">{item.variants.length ? 'Sizes' : 'Add-ons'}</span> : null}
        </div>
      </div>
      {qty > 0 && <span className="num absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">{qty}</span>}
    </button>
  )
}

function Cart({ onEdit, onDone }: { onEdit: (l: CartLine) => void; onDone?: () => void }) {
  const me = useAuth((s) => s.me)!
  const qc = useQueryClient()
  const cart = usePosCart()
  const outlet = useCurrentOutlet()
  const floor = useFloor()
  const [payFor, setPayFor] = useState<string>()
  const [tablePick, setTablePick] = useState(false)

  const preview = previewBill(cartPreviewLines(cart.lines), cart.type === 'DINE_IN' ? outlet?.serviceChargePct ?? 0 : 0, outlet?.roundOff ?? true)
  const tableLabel = floor.data?.find((t) => t.id === cart.tableId)?.label

  const submit = useMutation({
    mutationFn: async (charge: boolean) => {
      const items = cart.lines.map(toLineReq)
      const order = cart.targetOrderId
        ? await post<Order>(`/api/orders/${cart.targetOrderId}/items`, { items, sendToKitchen: true })
        : await post<Order>('/api/orders', {
          type: cart.type, tableId: cart.type === 'DINE_IN' ? cart.tableId : null, items, sendToKitchen: true,
          customerName: cart.customerName || null, customerPhone: cart.customerPhone || null,
          ...(platform ? { channel: cart.channel, platformOrderRef: cart.platformRef.trim() } : {}),
        }, { 'Idempotency-Key': cart.requestId })
      return { order, charge }
    },
    onSuccess: ({ order, charge }) => {
      qc.invalidateQueries({ queryKey: ['orders'] })
      qc.invalidateQueries({ queryKey: ['floor'] })
      cart.reset()
      if (charge && can(me, 'BILL_SETTLE')) setPayFor(order.id)
      else { toast.success(`Order #${order.orderNo} sent to kitchen`); onDone?.() }
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409 && cart.type === 'DINE_IN') setTablePick(true)
      toast.error(errorMessage(e))
    },
  })

  const platform = !cart.targetOrderId && cart.type === 'DELIVERY' && cart.channel !== 'DIRECT'
  const canSend = cart.lines.length > 0 && (cart.type !== 'DINE_IN' || !!cart.tableId || !!cart.targetOrderId) && (!platform || !!cart.platformRef.trim())
  const chargeFirst = cart.type !== 'DINE_IN' && !cart.targetOrderId

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F9' && canSend && !submit.isPending) { e.preventDefault(); submit.mutate(chargeFirst) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-3 border-b border-line p-4">
        {cart.targetOrderId ? (
          <div className="flex items-center justify-between rounded-lg bg-info-50 px-3 py-2 text-sm text-info">
            <span>Adding items to <b>{cart.targetLabel}</b></span>
            <Button variant="ghost" size="iconSm" aria-label="Stop adding" onClick={() => cart.reset()}><X /></Button>
          </div>
        ) : (
          <>
            <Segmented<OrderType> value={cart.type} onChange={(type) => cart.set({ type })} className="w-full" size="lg"
              options={[{ value: 'TAKEAWAY', label: 'Takeaway' }, { value: 'DINE_IN', label: 'Dine-in' }, { value: 'DELIVERY', label: 'Delivery' }]} />
            {cart.type === 'DINE_IN' ? (
              <button onClick={() => setTablePick(true)} className={cn('flex h-11 w-full items-center justify-between rounded-lg border px-3 text-sm', cart.tableId ? 'border-brand bg-brand-50 font-medium text-brand-700' : 'border-dashed border-line-strong text-ink-2')}>
                <span className="flex items-center gap-2"><UtensilsCrossed className="size-4" />{tableLabel ? `Table ${tableLabel}` : 'Choose a table'}</span>
                <span className="text-xs">Change</span>
              </button>
            ) : (
              <>
              {cart.type === 'DELIVERY' && (
                <Segmented<Channel> value={cart.channel} onChange={(channel) => cart.set({ channel })} className="w-full"
                  options={[{ value: 'DIRECT', label: 'Own' }, { value: 'SWIGGY', label: 'Swiggy' }, { value: 'ZOMATO', label: 'Zomato' }]} />
              )}
              {platform && (
                <Input autoFocus className="num h-11 text-base" placeholder={`${cart.channel === 'SWIGGY' ? 'Swiggy' : 'Zomato'} order ID (required)`}
                  value={cart.platformRef} onChange={(e) => cart.set({ platformRef: e.target.value })} aria-invalid={cart.lines.length > 0 && !cart.platformRef.trim()} />
              )}
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="Customer name" value={cart.customerName} onChange={(e) => cart.set({ customerName: e.target.value })} />
                <Input placeholder="Phone" inputMode="tel" value={cart.customerPhone} onChange={(e) => cart.set({ customerPhone: e.target.value })} />
              </div>
              <RegularChip phone={cart.customerPhone} onName={(n) => !cart.customerName && cart.set({ customerName: n })} />
              </>
            )}
          </>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {cart.lines.length === 0 ? (
          <EmptyState icon={<ShoppingBag />} title="No items yet" body="Tap a dish to add it." />
        ) : (
          <ul className="divide-y divide-line">
            {cart.lines.map((l) => (
              <li key={l.key} className="px-4 py-3">
                <div className="flex items-start gap-2">
                  <FoodMark type={l.item.foodType} className="mt-1" />
                  <button className="min-w-0 flex-1 text-left" onClick={() => onEdit(l)}>
                    <p className="text-sm font-medium leading-snug">{l.item.name}</p>
                    {lineDetail(l) && <p className="text-xs text-ink-3">{lineDetail(l)}</p>}
                    {l.notes && <p className="text-xs text-warn">“{l.notes}”</p>}
                  </button>
                  <span className="num text-sm font-medium">{money(unitPrice(l) * l.quantity)}</span>
                </div>
                <div className="mt-2 flex items-center gap-2 pl-5">
                  <div className="inline-flex items-center rounded-lg border border-line">
                    <button aria-label="Less" className="flex size-9 items-center justify-center text-ink-2" onClick={() => (l.quantity === 1 ? cart.remove(l.key) : cart.update(l.key, { quantity: l.quantity - 1 }))}>{l.quantity === 1 ? <Trash2 className="size-4" /> : <Minus className="size-4" />}</button>
                    <span className="num w-7 text-center text-sm font-semibold">{l.quantity}</span>
                    <button aria-label="More" className="flex size-9 items-center justify-center text-ink-2" onClick={() => cart.update(l.key, { quantity: Math.min(99, l.quantity + 1) })}><Plus className="size-4" /></button>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => onEdit(l)}><StickyNote />{l.notes ? 'Edit note' : 'Note'}</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t border-line bg-subtle p-4">
        <div className="space-y-0.5 text-sm text-ink-2">
          <div className="flex justify-between"><span>Items</span><span className="num">{money(preview.subtotal)}</span></div>
          {preview.serviceCharge > 0 && <div className="flex justify-between"><span>Service charge</span><span className="num">{money(preview.serviceCharge)}</span></div>}
          <div className="flex justify-between"><span>GST</span><span className="num">{money(preview.tax)}</span></div>
          <div className="mt-1.5 flex justify-between border-t border-dashed border-line-strong pt-2 text-lg font-semibold text-ink"><span>Total</span><span className="num">{money(preview.total)}</span></div>
        </div>
        <div className="flex gap-2">
          {cart.lines.length > 0 && <Button size="xl" variant="ghost" aria-label="Clear order" onClick={() => cart.reset()}><Trash2 /></Button>}
          {chargeFirst ? (
            <Button variant="accent" size="xl" className="flex-1" disabled={!canSend} loading={submit.isPending} onClick={() => submit.mutate(true)}>
              Charge <span className="num">{money(preview.total)}</span><kbd className="num ml-1 rounded-sm bg-ink/10 px-1.5 text-xs">F9</kbd>
            </Button>
          ) : (
            <>
              <Button variant="primary" size="xl" className="flex-1" disabled={!canSend} loading={submit.isPending && !submit.variables} onClick={() => submit.mutate(false)}>
                <ChefHat />Send to kitchen<kbd className="num ml-1 rounded-sm bg-white/15 px-1.5 text-xs">F9</kbd>
              </Button>
              {can(me, 'BILL_SETTLE') && <Button size="xl" disabled={!canSend} loading={submit.isPending && !!submit.variables} onClick={() => submit.mutate(true)}>Send & pay</Button>}
            </>
          )}
        </div>
      </div>

      {tablePick && <TablePicker onPick={(id) => { cart.set({ tableId: id }); setTablePick(false) }} onClose={() => setTablePick(false)} />}
      {payFor && <PaymentDialog orderId={payFor} onClose={() => setPayFor(undefined)} onDone={() => onDone?.()} />}
    </div>
  )
}

function TablePicker({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const floor = useFloor()
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Choose a table" description="Busy tables already have a running order; add to it from Running." size="lg">
      {floor.isLoading ? <Skeleton className="h-40" /> : (
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {floor.data?.map((t) => (
            <button key={t.id} disabled={t.state !== 'FREE'} onClick={() => onPick(t.id)}
              className={cn('flex h-16 flex-col items-center justify-center rounded-lg border text-sm font-semibold', t.state === 'FREE' ? 'border-line hover:border-brand hover:bg-brand-50' : 'border-transparent bg-ink/5 text-ink-3')}>
              {t.label}<span className="text-[11px] font-normal">{t.state === 'FREE' ? `${t.seats} seats` : 'Busy'}</span>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  )
}

// ---------------------------------------------------------------- running orders

function Running({ orders, loading, error, onAddItems }: { orders?: Order[]; loading: boolean; error: unknown; onAddItems: (o: Order) => void }) {
  const [selected, setSelected] = useState<string>()
  if (error) return <ErrorState error={error} />
  const sorted = [...(orders ?? [])].sort((a, b) => Number(b.billRequested) - Number(a.billRequested) || a.createdAt.localeCompare(b.createdAt))
  return (
    <div className="flex h-full">
      <div className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-4">
        {loading ? <Skeleton className="h-40" /> : sorted.length === 0 ? (
          <EmptyState icon={<UtensilsCrossed />} title="No running orders" body="Orders sent to the kitchen and not yet paid show up here." />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {sorted.map((o) => (
              <button key={o.id} onClick={() => setSelected(o.id)} className={cn('rounded-xl border bg-surface p-4 text-left shadow-card transition-colors', selected === o.id ? 'border-brand ring-1 ring-brand' : 'border-line hover:border-line-strong')}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-base font-semibold">{orderWhere(o)}</p>
                    <p className="text-xs text-ink-3">#{o.orderNo} · {o.items.filter((i) => !i.cancelled).length} items</p>
                  </div>
                  <OrderStatusBadge status={o.status} />
                </div>
                <div className="mt-3 flex items-end justify-between">
                  {o.billRequested ? <span className="rounded-md bg-info-50 px-2 py-0.5 text-xs font-medium text-info">Bill requested</span> : <span />}
                  <span className="num text-lg font-semibold">{money(o.total)}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
      {selected && (
        <aside className="fixed inset-0 z-30 bg-surface lg:static lg:w-[420px] lg:shrink-0 lg:border-l lg:border-line">
          <div className="flex h-full flex-col">
            <div className="flex justify-end p-2 lg:hidden"><Button variant="ghost" size="icon" aria-label="Close" onClick={() => setSelected(undefined)}><X /></Button></div>
            <div className="min-h-0 flex-1"><OrderPanel orderId={selected} onAddItems={onAddItems} onClosed={() => setSelected(undefined)} /></div>
          </div>
        </aside>
      )}
    </div>
  )
}

/** Loyalty at the till: shows a returning guest's visits and points as soon as the phone is typed. */
function RegularChip({ phone, onName }: { phone: string; onName: (n: string) => void }) {
  const digits = phone.replace(/\D/g, '')
  const q = useQuery({
    queryKey: ['regular', digits.slice(-10)], enabled: digits.length >= 10, staleTime: 60_000,
    queryFn: async () => (await get<Customer | undefined>(`/api/customers/lookup?phone=${digits}`)) ?? null,
  })
  const c = q.data
  useEffect(() => { if (c?.name) onName(c.name) }, [c?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return digits.length >= 10 && q.isSuccess ? <p className="text-xs text-ink-3">New guest: this bill starts their loyalty card.</p> : null
  const free = (c.visits + 1) % 5 === 0
  return (
    <p className={cn('rise-in rounded-sm px-2.5 py-1.5 text-xs font-medium', free ? 'bg-ok text-white' : 'bg-brand-50 text-ink')}>
      {free ? `Visit #${c.visits + 1}: this one's free (up to ₹500)` : `Regular · ${c.visits} visits · ${c.points} points (₹${c.points} off if they want it)`}
    </p>
  )
}
