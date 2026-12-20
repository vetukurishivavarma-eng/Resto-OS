import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Store } from 'lucide-react'
import { toast } from 'sonner'
import { get, post, put, errorMessage, ApiError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { Me, Outlet, Restaurant, Tax } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Segmented, Switch, Textarea } from '@/components/ui/form'
import { Badge, Card, CardHeader, ErrorState, Skeleton } from '@/components/ui/misc'

const showError = (e: unknown) => toast.error(e instanceof ApiError && e.fields ? Object.values(e.fields)[0] : errorMessage(e))

export function SettingsPage() {
  const [tab, setTab] = useState<'restaurant' | 'outlet' | 'taxes' | 'outlets'>('restaurant')
  return (
    <div className="space-y-4">
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'restaurant', label: 'Restaurant & GST' }, { value: 'outlet', label: 'This outlet & receipts' }, { value: 'taxes', label: 'Tax rates' }, { value: 'outlets', label: 'Outlets' },
      ]} />
      {tab === 'restaurant' && <RestaurantForm />}
      {tab === 'outlet' && <CurrentOutletForm />}
      {tab === 'taxes' && <Taxes />}
      {tab === 'outlets' && <Outlets />}
    </div>
  )
}

function RestaurantForm() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['restaurant'], queryFn: () => get<Restaurant>('/api/restaurant') })
  const [f, setF] = useState<Restaurant>()
  useEffect(() => { if (q.data) setF(q.data) }, [q.data])
  const save = useMutation({
    mutationFn: () => put<Restaurant>('/api/restaurant', { ...f, gstin: f!.gstin?.toUpperCase() || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['restaurant'] }); qc.invalidateQueries({ queryKey: ['me'] }); toast.success('Saved') },
    onError: showError,
  })
  if (q.error) return <ErrorState error={q.error} />
  if (!f) return <Skeleton className="h-64 rounded-xl" />
  const set = (k: keyof Restaurant) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  return (
    <Card className="max-w-3xl">
      <CardHeader title="Restaurant profile" description="Printed at the top of every bill." />
      <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
        <Field label="Display name">{(id) => <Input id={id} value={f.name} onChange={set('name')} />}</Field>
        <Field label="Legal / registered name" optional>{(id) => <Input id={id} value={f.legalName ?? ''} onChange={set('legalName')} />}</Field>
        <Field label="GSTIN" optional hint="Each outlet can override this if registered separately">{(id) => <Input id={id} value={f.gstin ?? ''} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} />}</Field>
        <Field label="FSSAI licence" optional>{(id) => <Input id={id} value={f.fssaiNo ?? ''} onChange={set('fssaiNo')} />}</Field>
        <Field label="Phone" optional>{(id) => <Input id={id} value={f.phone ?? ''} onChange={set('phone')} />}</Field>
        <Field label="Email" optional>{(id) => <Input id={id} type="email" value={f.email ?? ''} onChange={set('email')} />}</Field>
        <Field label="Google review link" optional className="sm:col-span-2" hint="Guests who rate 4–5 stars after the bill are asked to post here. Low ratings only come to you. Google Maps → your business → Share review link.">
          {(id) => <Input id={id} value={f.googleReviewUrl ?? ''} onChange={set('googleReviewUrl')} placeholder="https://g.page/r/…/review" />}
        </Field>
      </div>
      <div className="flex justify-end border-t border-line bg-subtle px-5 py-3"><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save changes</Button></div>
    </Card>
  )
}

function OutletForm({ outlet, onSave, saving }: { outlet?: Outlet; onSave: (o: Partial<Outlet>) => void; saving: boolean }) {
  const [f, setF] = useState<Partial<Outlet>>(outlet ?? { name: '', serviceChargePct: 0, roundOff: true, invoicePrefix: 'INV', receiptFooter: 'Thank you! Visit again.' })
  const set = (k: keyof Outlet) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  return (
    <>
      <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
        <Field label="Outlet name">{(id) => <Input id={id} value={f.name ?? ''} onChange={set('name')} />}</Field>
        <Field label="Phone" optional>{(id) => <Input id={id} value={f.phone ?? ''} onChange={set('phone')} />}</Field>
        <Field label="Address" optional className="sm:col-span-2">{(id) => <Input id={id} value={f.address ?? ''} onChange={set('address')} />}</Field>
        <Field label="City" optional>{(id) => <Input id={id} value={f.city ?? ''} onChange={set('city')} />}</Field>
        <Field label="GST state code" optional hint="Two digits, e.g. 36 for Telangana">{(id) => <Input id={id} value={f.stateCode ?? ''} onChange={set('stateCode')} maxLength={2} inputMode="numeric" />}</Field>
        <Field label="Outlet GSTIN" optional hint="Leave blank to use the restaurant's">{(id) => <Input id={id} value={f.gstin ?? ''} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} />}</Field>
        <Field label="Bill number prefix">{(id) => <Input id={id} value={f.invoicePrefix ?? ''} onChange={(e) => setF({ ...f, invoicePrefix: e.target.value.toUpperCase() })} maxLength={8} />}</Field>
        <Field label="Opens at" optional>{(id) => <Input id={id} type="time" value={f.opensAt?.slice(0, 5) ?? ''} onChange={set('opensAt')} />}</Field>
        <Field label="Closes at" optional>{(id) => <Input id={id} type="time" value={f.closesAt?.slice(0, 5) ?? ''} onChange={set('closesAt')} />}</Field>
        <Field label="Service charge on dine-in (%)" hint="0 to turn off. Shown as a separate line.">{(id) => <Input id={id} inputMode="decimal" value={String(f.serviceChargePct ?? 0)} onChange={(e) => setF({ ...f, serviceChargePct: e.target.value as unknown as number })} />}</Field>
        <Field label="Swiggy commission (%)" hint="Your contract rate. Used to estimate what you keep.">{(id) => <Input id={id} inputMode="decimal" value={String(f.swiggyCommissionPct ?? 0)} onChange={(e) => setF({ ...f, swiggyCommissionPct: e.target.value as unknown as number })} />}</Field>
        <Field label="Zomato commission (%)" hint="Your contract rate. Used to estimate what you keep.">{(id) => <Input id={id} inputMode="decimal" value={String(f.zomatoCommissionPct ?? 0)} onChange={(e) => setF({ ...f, zomatoCommissionPct: e.target.value as unknown as number })} />}</Field>
        <div className="sm:col-span-2 rounded-md border border-dashed border-line-strong p-4">
          <p className="eyebrow text-ink-2">Live floor targets (minutes)</p>
          <p className="mt-1 text-xs text-ink-3">Past these, a table turns red on the floor map with frustrated guests, and shows in "Kept waiting too long".</p>
          <div className="mt-3 grid grid-cols-2 items-end gap-3 md:grid-cols-5">
            {([['waitCallMin', 'Answer a waiter call', 2], ['waitOrderMin', 'Take the order', 2], ['waitFoodMin', 'Food out of kitchen', 20], ['waitServeMin', 'Serve ready food', 2], ['waitBillMin', 'Bring the bill', 5]] as const).map(([k, label, def]) => (
              <Field key={k} label={label}>{(id) => <Input id={id} className="num" inputMode="numeric" value={String(f[k] ?? def)} onChange={(e) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '') as unknown as number })} />}</Field>
            ))}
          </div>
        </div>
        <Field label="UPI ID" optional hint="Guests pay the bill from their own UPI app, from the table QR or the online order page.">{(id) => <Input id={id} value={f.upiId ?? ''} onChange={set('upiId')} placeholder="yourshop@okicici" />}</Field>
        <div className="flex flex-col justify-end gap-2 pb-2">
          <Switch checked={!!f.onlineOrdering} onChange={(v) => setF({ ...f, onlineOrdering: v })} label="Take orders on your own page (no commission)" />
          {outlet?.onlineOrdering && <OnlineLink token={outlet.publicToken} />}
        </div>
        <div className="flex items-end pb-2"><Switch checked={!!f.roundOff} onChange={(v) => setF({ ...f, roundOff: v })} label="Round bills to the nearest rupee" /></div>
        <Field label="Receipt header" optional className="sm:col-span-2">{(id) => <Input id={id} value={f.receiptHeader ?? ''} onChange={set('receiptHeader')} placeholder="e.g. Pure veg · Since 1998" />}</Field>
        <Field label="Receipt footer" optional className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} className="min-h-12" value={f.receiptFooter ?? ''} onChange={set('receiptFooter')} />}</Field>
      </div>
      <div className="flex justify-end border-t border-line bg-subtle px-5 py-3">
        <Button variant="primary" loading={saving} disabled={!f.name?.trim()} onClick={() => onSave({ ...f, serviceChargePct: Number(f.serviceChargePct) || 0, swiggyCommissionPct: Number(f.swiggyCommissionPct) || 0, zomatoCommissionPct: Number(f.zomatoCommissionPct) || 0, waitCallMin: mins(f.waitCallMin, 2), waitOrderMin: mins(f.waitOrderMin, 2), waitFoodMin: mins(f.waitFoodMin, 20), waitServeMin: mins(f.waitServeMin, 2), waitBillMin: mins(f.waitBillMin, 5), upiId: f.upiId ?? '', stateCode: f.stateCode || undefined, gstin: f.gstin || undefined, opensAt: f.opensAt || undefined, closesAt: f.closesAt || undefined })}>Save outlet</Button>
      </div>
    </>
  )
}

function OnlineLink({ token }: { token: string }) {
  const url = `${location.origin}/o/${token}`
  return (
    <p className="flex items-center gap-2 text-xs">
      <a href={url} target="_blank" rel="noreferrer" className="truncate font-medium underline decoration-accent decoration-2 underline-offset-2">{url.replace(/^https?:\/\//, '')}</a>
      <button className="shrink-0 rounded-sm border border-line-strong px-2 py-0.5" onClick={() => { navigator.clipboard.writeText(url); toast.success('Link copied. Put it on Instagram, Google and WhatsApp.') }}>Copy</button>
    </p>
  )
}

function CurrentOutletForm() {
  const qc = useQueryClient()
  const outletId = useAuth((s) => s.outletId)
  const q = useQuery({ queryKey: ['outlets'], queryFn: () => get<Outlet[]>('/api/outlets') })
  const outlet = q.data?.find((o) => o.id === outletId)
  const save = useMutation({
    mutationFn: (o: Partial<Outlet>) => put(`/api/outlets/${outletId}`, o),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['outlets'] }); qc.invalidateQueries({ queryKey: ['me'] }); toast.success('Outlet saved') },
    onError: showError,
  })
  if (q.error) return <ErrorState error={q.error} />
  if (!outlet) return <Skeleton className="h-96 rounded-xl" />
  return <Card className="max-w-3xl"><CardHeader title={outlet.name} description="Billing and receipt settings for this outlet." /><OutletForm key={outlet.id} outlet={outlet} onSave={(o) => save.mutate(o)} saving={save.isPending} /></Card>
}

function Outlets() {
  const qc = useQueryClient()
  const setMe = useAuth((s) => s.setMe)
  const q = useQuery({ queryKey: ['outlets'], queryFn: () => get<Outlet[]>('/api/outlets') })
  const [adding, setAdding] = useState(false)
  const create = useMutation({
    mutationFn: (o: Partial<Outlet>) => post<Outlet>('/api/outlets', o),
    onSuccess: async (o) => {
      qc.invalidateQueries({ queryKey: ['outlets'] })
      setMe(await get<Me>('/api/auth/me'))
      toast.success(`${o.name} added. Switch to it from the outlet menu to add tables.`)
      setAdding(false)
    },
    onError: showError,
  })
  return (
    <div className="max-w-3xl space-y-3">
      <Button variant="primary" onClick={() => setAdding(true)}><Plus />Add outlet</Button>
      <Card>
        {!q.data ? <Skeleton className="m-5 h-24" /> : (
          <ul className="divide-y divide-line">
            {q.data.map((o) => (
              <li key={o.id} className="flex items-center gap-3 px-5 py-3">
                <Store className="size-5 text-ink-3" />
                <div className="flex-1"><p className="text-sm font-medium">{o.name}</p><p className="text-xs text-ink-3">{[o.address, o.city].filter(Boolean).join(', ') || 'No address'} · bills {o.invoicePrefix}-…</p></div>
                {!o.active && <Badge tone="red">Inactive</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {adding && (
        <Dialog open onOpenChange={setAdding} title="New outlet" description="Menu and taxes are shared; tables and staff are per outlet." size="lg">
          <div className="-mx-5 -mb-4"><OutletForm onSave={(o) => create.mutate(o)} saving={create.isPending} /></div>
        </Dialog>
      )}
    </div>
  )
}

function Taxes() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['taxes'], queryFn: () => get<Tax[]>('/api/taxes') })
  const [edit, setEdit] = useState<Partial<Tax> | null>(null)
  const save = useMutation({
    mutationFn: (t: Partial<Tax>) => (t.id ? put(`/api/taxes/${t.id}`, t) : post('/api/taxes', t)),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['taxes'] }); qc.invalidateQueries({ queryKey: ['menu'] }); toast.success('Tax saved'); setEdit(null) },
    onError: showError,
  })
  return (
    <div className="max-w-3xl space-y-3">
      <p className="text-sm text-ink-3">Rates apply to new orders. Bills already issued keep the rate they were billed at. Confirm the correct treatment for your business with your accountant.</p>
      <Button variant="primary" onClick={() => setEdit({ name: '', ratePct: 5, inclusive: false, splitCgstSgst: true, isDefault: false, active: true })}><Plus />Add tax rate</Button>
      <Card>
        {!q.data ? <Skeleton className="m-5 h-24" /> : (
          <ul className="divide-y divide-line">
            {q.data.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-5 py-3">
                <button className="flex-1 text-left" onClick={() => setEdit(t)}>
                  <p className="text-sm font-medium">{t.name}</p>
                  <p className="text-xs text-ink-3">{t.ratePct}% · {t.inclusive ? 'included in menu price' : 'added on top'} · {t.splitCgstSgst ? 'CGST + SGST' : 'single line (e.g. IGST)'}</p>
                </button>
                {t.isDefault && <Badge tone="green">Default</Badge>}
                {!t.active && <Badge tone="red">Off</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {edit && (
        <Dialog open onOpenChange={(o) => !o && setEdit(null)} title={edit.id ? `Edit ${edit.name}` : 'New tax rate'} size="sm"
          footer={<Button variant="primary" disabled={!edit.name?.trim()} loading={save.isPending} onClick={() => save.mutate({ ...edit, ratePct: Number(edit.ratePct) })}>Save</Button>}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name">{(id) => <Input id={id} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="GST 5%" />}</Field>
              <Field label="Rate %">{(id) => <Input id={id} inputMode="decimal" value={String(edit.ratePct)} onChange={(e) => setEdit({ ...edit, ratePct: e.target.value as unknown as number })} />}</Field>
            </div>
            <Switch checked={!!edit.inclusive} onChange={(v) => setEdit({ ...edit, inclusive: v })} label="Menu prices include this tax" />
            <Switch checked={!!edit.splitCgstSgst} onChange={(v) => setEdit({ ...edit, splitCgstSgst: v })} label="Show as CGST + SGST" />
            <Switch checked={!!edit.isDefault} onChange={(v) => setEdit({ ...edit, isDefault: v })} label="Use for dishes without their own rate" />
            <Switch checked={edit.active !== false} onChange={(v) => setEdit({ ...edit, active: v })} label="Active" />
          </div>
        </Dialog>
      )}
    </div>
  )
}

/** Minutes field → 1..120, falling back to the default when empty. */
const mins = (v: unknown, def: number) => Math.min(120, Math.max(1, Number(v) || def))
