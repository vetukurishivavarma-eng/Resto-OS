import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { BookOpen, ImagePlus, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, del, get, patch, post, put, errorMessage } from '@/lib/api'
import { money } from '@/lib/format'
import { useMenu } from '@/lib/queries'
import type { Category, MenuItem, Station, Tax } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, confirm } from '@/components/ui/dialog'
import { Field, Input, Select, Switch, Textarea } from '@/components/ui/form'
import { Card, EmptyState, ErrorState, FoodMark, Skeleton } from '@/components/ui/misc'

const STATIONS: [Station, string][] = [['KITCHEN', 'Kitchen'], ['GRILL', 'Grill / Tandoor'], ['BEVERAGE', 'Beverage'], ['DESSERT', 'Dessert']]

export function MenuPage() {
  const menu = useMenu()
  const qc = useQueryClient()
  const [cat, setCat] = useState<string>()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<MenuItem | 'new' | null>(null)
  const [catDialog, setCatDialog] = useState<Category | 'new' | null>(null)
  const active = cat ?? menu.data?.categories[0]?.id
  const items = useMemo(() => {
    const all = menu.data?.items ?? []
    const t = q.trim().toLowerCase()
    return t ? all.filter((i) => i.name.toLowerCase().includes(t)) : all.filter((i) => i.categoryId === active)
  }, [menu.data, active, q])

  const toggle = useMutation({
    mutationFn: ({ id, available }: { id: string; available: boolean }) => patch(`/api/menu/items/${id}/availability`, { available }),
    onMutate: ({ id, available }) => qc.setQueryData(['menu'], (m: typeof menu.data) => m && { ...m, items: m.items.map((i) => (i.id === id ? { ...i, available } : i)) }),
    onError: (e) => { toast.error(errorMessage(e)); qc.invalidateQueries({ queryKey: ['menu'] }) },
  })

  if (menu.error) return <ErrorState error={menu.error} onRetry={() => menu.refetch()} />
  const cats = menu.data?.categories ?? []
  const current = cats.find((c) => c.id === active)

  return (
    <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
      <Card className="h-fit p-2">
        <div className="flex items-center justify-between px-2 py-1.5">
          <span className="text-xs font-semibold tracking-wide text-ink-3 uppercase">Categories</span>
          <Button variant="ghost" size="iconSm" aria-label="Add category" onClick={() => setCatDialog('new')}><Plus /></Button>
        </div>
        {!menu.data ? <Skeleton className="m-2 h-40" /> : cats.length === 0 ? <p className="px-2 py-4 text-sm text-ink-3">Add your first category.</p> : (
          <div className="flex gap-1 overflow-x-auto lg:flex-col">
            {cats.map((c) => (
              <button key={c.id} onClick={() => { setCat(c.id); setQ('') }} className={cn('flex h-9 shrink-0 items-center justify-between gap-2 rounded-lg px-2.5 text-left text-sm font-medium', active === c.id && !q ? 'bg-brand-50 text-brand-700' : 'text-ink-2 hover:bg-ink/5')}>
                {c.name}<span className="num text-xs text-ink-3">{menu.data!.items.filter((i) => i.categoryId === c.id).length}</span>
              </button>
            ))}
          </div>
        )}
      </Card>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search all dishes" className="pl-9" />
          </div>
          {current && !q && <Button variant="ghost" onClick={() => setCatDialog(current)}><Pencil />Rename “{current.name}”</Button>}
          <Button variant="primary" onClick={() => setEditing('new')} disabled={cats.length === 0}><Plus />Add dish</Button>
        </div>
        <Card className="overflow-hidden">
          {!menu.data ? <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div> : items.length === 0 ? (
            <EmptyState icon={<BookOpen />} title={q ? 'No dish matches' : 'No dishes in this category'} action={!q && cats.length > 0 && <Button onClick={() => setEditing('new')}><Plus />Add dish</Button>} />
          ) : (
            <ul className="divide-y divide-line">
              {items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 px-4 py-3">
                  {i.imageUrl ? <img src={i.imageUrl} alt="" className="size-11 rounded-lg object-cover" /> : <div className="flex size-11 items-center justify-center rounded-lg bg-ink/5 text-sm font-semibold text-ink-3">{i.name.slice(0, 2)}</div>}
                  <button className="min-w-0 flex-1 text-left" onClick={() => setEditing(i)}>
                    <p className="flex items-center gap-2 text-sm font-medium"><FoodMark type={i.foodType} />{i.name}</p>
                    <p className="truncate text-xs text-ink-3">
                      {STATIONS.find((s) => s[0] === i.station)?.[1]} · GST {i.taxRatePct}%{i.taxInclusive ? ' incl.' : ''}
                      {i.variants.length ? ` · ${i.variants.map((v) => v.name).join('/')}` : ''}{i.addOns.length ? ` · ${i.addOns.length} add-ons` : ''} · {i.prepMinutes} min
                    </p>
                    {i.stockLeft != null && <p className={cn('eyebrow mt-0.5', i.stockLeft <= i.lowStockAt ? 'text-danger' : 'text-ok')}>{i.stockLeft} portions left</p>}
                  </button>
                  <span className="num w-24 text-right text-sm font-medium">{i.variants.length ? i.variants.map((v) => money(v.price)).join(' / ') : money(i.price)}</span>
                  <div className="w-28"><Switch checked={i.available} onChange={(v) => toggle.mutate({ id: i.id, available: v })} label={<span className="text-xs text-ink-2">{i.available ? 'Available' : 'Sold out'}</span>} /></div>
                  <Button variant="ghost" size="iconSm" aria-label={`Edit ${i.name}`} onClick={() => setEditing(i)}><Pencil /></Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {editing && <ItemEditor item={editing === 'new' ? undefined : editing} categories={cats} defaultCategory={active} onClose={() => setEditing(null)} />}
      {catDialog && <CategoryDialog category={catDialog === 'new' ? undefined : catDialog} onClose={() => setCatDialog(null)} onSaved={(id) => setCat(id)} />}
    </div>
  )
}

function CategoryDialog({ category, onClose, onSaved }: { category?: Category; onClose: () => void; onSaved: (id: string) => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(category?.name ?? '')
  const save = useMutation({
    mutationFn: () => (category ? put<Category>(`/api/menu/categories/${category.id}`, { name, sortOrder: category.sortOrder }) : post<Category>('/api/menu/categories', { name, sortOrder: 99 })),
    onSuccess: (c) => { qc.invalidateQueries({ queryKey: ['menu'] }); onSaved(c.id); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: () => del(`/api/menu/categories/${category!.id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['menu'] }); toast.success('Category removed'); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={category ? 'Rename category' : 'New category'} size="sm"
      footer={<>
        {category && <Button variant="dangerOutline" loading={remove.isPending} onClick={async () => (await confirm({ title: `Remove ${category.name}?`, body: 'Only empty categories can be removed.', confirmLabel: 'Remove', danger: true })) && remove.mutate()}>Remove</Button>}
        <Button variant="primary" disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) save.mutate() }}>
        <Field label="Name">{(id) => <Input id={id} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tandoor" />}</Field>
      </form>
    </Dialog>
  )
}

const optionSchema = z.object({ id: z.string().optional(), name: z.string().trim().min(1, 'Name'), price: z.coerce.number<number>().min(0, '≥ 0') })
const itemSchema = z.object({
  categoryId: z.string().min(1, 'Choose a category'),
  name: z.string().trim().min(1, 'Enter a name').max(120),
  shortCode: z.string().max(10).optional(),
  description: z.string().max(400).optional(),
  price: z.coerce.number<number>({ message: 'Enter a price' }).min(0, 'Price can’t be negative'),
  foodType: z.enum(['VEG', 'NON_VEG', 'EGG']),
  station: z.enum(['KITCHEN', 'GRILL', 'BEVERAGE', 'DESSERT']),
  taxConfigId: z.string().optional(),
  available: z.boolean(),
  prepMinutes: z.coerce.number<number>({ message: 'Minutes' }).int().min(1, '1–120').max(120, '1–120'),
  stockLeft: z.string().regex(/^\d{0,6}$/, 'Whole number, or empty'),
  lowStockAt: z.coerce.number<number>().int().min(0).max(1000),
  variants: z.array(optionSchema),
  addOns: z.array(optionSchema),
})
type ItemForm = z.infer<typeof itemSchema>

function ItemEditor({ item, categories, defaultCategory, onClose }: { item?: MenuItem; categories: Category[]; defaultCategory?: string; onClose: () => void }) {
  const qc = useQueryClient()
  const taxes = useQuery({ queryKey: ['taxes'], queryFn: () => get<Tax[]>('/api/taxes') })
  const [image, setImage] = useState<File>()
  const [preview, setPreview] = useState(item?.imageUrl)
  const form = useForm<ItemForm>({
    resolver: zodResolver(itemSchema),
    defaultValues: {
      categoryId: item?.categoryId ?? defaultCategory ?? '', name: item?.name ?? '', shortCode: item?.shortCode ?? '', description: item?.description ?? '',
      price: item?.price ?? ('' as unknown as number), foodType: item?.foodType ?? 'VEG', station: item?.station ?? 'KITCHEN', taxConfigId: item?.taxConfigId ?? '',
      available: item?.available ?? true, variants: item?.variants ?? [], addOns: item?.addOns ?? [],
      prepMinutes: item?.prepMinutes ?? 15, stockLeft: item?.stockLeft == null ? '' : String(item.stockLeft), lowStockAt: item?.lowStockAt ?? 5,
    },
  })
  const variants = useFieldArray({ control: form.control, name: 'variants' })
  const addOns = useFieldArray({ control: form.control, name: 'addOns' })
  const err = form.formState.errors
  useEffect(() => () => { if (preview?.startsWith('blob:')) URL.revokeObjectURL(preview) }, [preview])
  const submit = () => {
    const vs = form.getValues('variants')
    if (vs.length && String(form.getValues('price')) === '') form.setValue('price', Number(vs[0].price) || 0) // sized dishes: base = first size
    return form.handleSubmit((v) => save.mutate(v))()
  }

  const save = useMutation({
    mutationFn: async (v: ItemForm) => {
      const body = { ...v, taxConfigId: v.taxConfigId || null, shortCode: v.shortCode || null, description: v.description || null, stockLeft: v.stockLeft === '' ? null : Number(v.stockLeft) }
      const { id } = item ? await put<{ id: string }>(`/api/menu/items/${item.id}`, body) : await post<{ id: string }>('/api/menu/items', body)
      if (image) {
        const fd = new FormData()
        fd.append('file', image)
        await api('POST', `/api/menu/items/${id}/image`, undefined, { raw: fd })
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['menu'] }); toast.success(item ? 'Dish updated' : 'Dish added'); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const archive = useMutation({
    mutationFn: () => del(`/api/menu/items/${item!.id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['menu'] }); toast.success('Dish removed from the menu'); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={item ? `Edit ${item.name}` : 'New dish'} size="lg"
      footer={<>
        {item && <Button variant="dangerOutline" className="mr-auto" loading={archive.isPending} onClick={async () => (await confirm({ title: `Remove ${item.name} from the menu?`, body: 'Past orders keep it. You can add it again later.', confirmLabel: 'Remove', danger: true })) && archive.mutate()}><Trash2 />Remove</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={save.isPending} onClick={submit}>Save dish</Button>
      </>}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="flex gap-4">
          <label className="flex size-24 shrink-0 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-line-strong bg-subtle text-xs text-ink-3 hover:border-brand">
            {preview ? <img src={preview} alt="" className="size-full object-cover" /> : <><ImagePlus className="mb-1 size-5" />Photo</>}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => {
              const f = e.target.files?.[0]
              if (!f) return
              if (f.size > 2 * 1024 * 1024) return toast.error('Photo must be under 2 MB')
              setImage(f)
              setPreview(URL.createObjectURL(f))
            }} />
          </label>
          <div className="grid flex-1 gap-4 sm:grid-cols-2">
            <Field label="Dish name" error={err.name?.message} className="sm:col-span-2">{(id) => <Input id={id} {...form.register('name')} aria-invalid={!!err.name} />}</Field>
            <Field label="Category" error={err.categoryId?.message}>{(id) => <Select id={id} {...form.register('categoryId')}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
            <Field label="Price (₹)" error={err.price?.message} hint={variants.fields.length ? 'Sizes below set their own prices' : undefined}>{(id) => <Input id={id} inputMode="decimal" {...form.register('price')} aria-invalid={!!err.price} />}</Field>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Type">{(id) => <Select id={id} {...form.register('foodType')}><option value="VEG">Veg</option><option value="NON_VEG">Non-veg</option><option value="EGG">Egg</option></Select>}</Field>
          <Field label="Prepared at" hint="Which kitchen screen gets it">{(id) => <Select id={id} {...form.register('station')}>{STATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
          <Field label="GST">{(id) => (
            <Select id={id} {...form.register('taxConfigId')}>
              <option value="">Default{taxes.data?.find((t) => t.isDefault) ? ` (${taxes.data.find((t) => t.isDefault)!.name})` : ''}</option>
              {taxes.data?.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          )}</Field>
          <Field label="Short code" optional hint="Type it in POS search">{(id) => <Input id={id} {...form.register('shortCode')} maxLength={10} />}</Field>
          <Field label="Description" optional className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} className="min-h-10" {...form.register('description')} />}</Field>
        </div>

        <OptionList title="Sizes" hint="e.g. Half / Full. Staff must pick one." fields={variants.fields} register={(i, f) => form.register(`variants.${i}.${f}`)}
          onAdd={() => variants.append({ name: '', price: '' as unknown as number })} onRemove={variants.remove} errors={err.variants} />
        <OptionList title="Add-ons" hint="Optional extras, e.g. Extra cheese." fields={addOns.fields} register={(i, f) => form.register(`addOns.${i}.${f}`)}
          onAdd={() => addOns.append({ name: '', price: '' as unknown as number })} onRemove={addOns.remove} errors={err.addOns} />

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Kitchen time (min)" error={err.prepMinutes?.message} hint="KOT turns red after this">{(id) => <Input id={id} inputMode="numeric" {...form.register('prepMinutes')} />}</Field>
          <Field label="Portions left" optional error={err.stockLeft?.message} hint="Counts down with each order; sold out at 0">{(id) => <Input id={id} inputMode="numeric" placeholder="Not counted" {...form.register('stockLeft')} />}</Field>
          <Field label="Warn when at" hint="Shows “running low”">{(id) => <Input id={id} inputMode="numeric" {...form.register('lowStockAt')} />}</Field>
        </div>
        <Switch checked={form.watch('available')} onChange={(v) => form.setValue('available', v)} label="Available to order" />
      </form>
    </Dialog>
  )
}

function OptionList({ title, hint, fields, register, onAdd, onRemove, errors }: {
  title: string; hint: string; fields: { id: string }[]
  register: (i: number, f: 'name' | 'price') => ReturnType<ReturnType<typeof useForm<ItemForm>>['register']>
  onAdd: () => void; onRemove: (i: number) => void; errors?: unknown
}) {
  return (
    <section className="rounded-xl border border-line p-4">
      <div className="mb-3 flex items-center justify-between">
        <div><p className="text-sm font-medium">{title}</p><p className="text-xs text-ink-3">{hint}</p></div>
        <Button size="sm" onClick={onAdd} type="button"><Plus />Add</Button>
      </div>
      {fields.length === 0 ? <p className="text-xs text-ink-3">None</p> : (
        <div className="space-y-2">
          {fields.map((f, i) => (
            <div key={f.id} className="grid grid-cols-[1fr_110px_auto] gap-2">
              <Input placeholder="Name" {...register(i, 'name')} aria-label={`${title} ${i + 1} name`} />
              <Input placeholder="₹" inputMode="decimal" {...register(i, 'price')} aria-label={`${title} ${i + 1} price`} />
              <Button variant="ghost" size="icon" type="button" aria-label="Remove" onClick={() => onRemove(i)}><Trash2 /></Button>
            </div>
          ))}
        </div>
      )}
      {errors ? <p className="mt-2 text-xs text-danger">Each {title.toLowerCase().replace(/s$/, '')} needs a name and a price.</p> : null}
    </section>
  )
}
