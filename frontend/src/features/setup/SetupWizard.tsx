import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Check, ClipboardPaste, Plus, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { post, errorMessage, ApiError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { FoodType, Me, Role, Station } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Field, Input, Select, Switch, Textarea } from '@/components/ui/form'
import { Dialog } from '@/components/ui/dialog'
import { parseMenu } from '@/lib/menuImport'
import { Card, FoodMark } from '@/components/ui/misc'
import { Logo } from '../auth/Logo'

const TYPES = [
  ['CASUAL_DINING', 'Casual dining'], ['QSR', 'Quick service'], ['FINE_DINING', 'Fine dining'], ['CAFE', 'Café'],
  ['CLOUD_KITCHEN', 'Cloud kitchen'], ['BAKERY', 'Bakery / sweets'], ['BAR', 'Bar & lounge'],
] as const

const STATES: [string, string][] = [
  ['37', 'Andhra Pradesh'], ['29', 'Karnataka'], ['27', 'Maharashtra'], ['33', 'Tamil Nadu'], ['36', 'Telangana'], ['32', 'Kerala'],
  ['07', 'Delhi'], ['24', 'Gujarat'], ['09', 'Uttar Pradesh'], ['19', 'West Bengal'], ['08', 'Rajasthan'], ['06', 'Haryana'], ['03', 'Punjab'],
  ['23', 'Madhya Pradesh'], ['21', 'Odisha'], ['10', 'Bihar'], ['30', 'Goa'], ['18', 'Assam'], ['20', 'Jharkhand'], ['22', 'Chhattisgarh'],
]

interface Item { name: string; category: string; price: string; foodType: FoodType; station: Station }
interface StaffRow { name: string; username: string; password: string; role: Exclude<Role, 'OWNER'> }

const SAMPLE_CATEGORIES = ['Starters', 'Main Course', 'Biryani', 'Breads', 'Beverages', 'Desserts']
const SAMPLE_ITEMS: Item[] = [
  { name: 'Paneer Tikka', category: 'Starters', price: '260', foodType: 'VEG', station: 'GRILL' },
  { name: 'Chicken 65', category: 'Starters', price: '280', foodType: 'NON_VEG', station: 'KITCHEN' },
  { name: 'Dal Tadka', category: 'Main Course', price: '190', foodType: 'VEG', station: 'KITCHEN' },
  { name: 'Butter Chicken', category: 'Main Course', price: '320', foodType: 'NON_VEG', station: 'KITCHEN' },
  { name: 'Chicken Biryani', category: 'Biryani', price: '280', foodType: 'NON_VEG', station: 'KITCHEN' },
  { name: 'Veg Biryani', category: 'Biryani', price: '220', foodType: 'VEG', station: 'KITCHEN' },
  { name: 'Butter Naan', category: 'Breads', price: '55', foodType: 'VEG', station: 'GRILL' },
  { name: 'Masala Chai', category: 'Beverages', price: '40', foodType: 'VEG', station: 'BEVERAGE' },
  { name: 'Sweet Lassi', category: 'Beverages', price: '90', foodType: 'VEG', station: 'BEVERAGE' },
  { name: 'Gulab Jamun', category: 'Desserts', price: '80', foodType: 'VEG', station: 'DESSERT' },
]

const STEPS = ['Restaurant', 'Outlet', 'GST & currency', 'Categories', 'Menu items', 'Staff', 'Tables', 'Start'] as const

const gstin = z.string().regex(/^$|^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'GSTIN looks wrong (15 characters, e.g. 36ABCDE1234F1Z5)')

export function SetupWizard() {
  const me = useAuth((s) => s.me)!
  const setMe = useAuth((s) => s.setMe)
  const qc = useQueryClient()
  const nav = useNavigate()
  const [step, setStep] = useState(0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const [rest, setRest] = useState({ name: me.restaurant.name, restaurantType: 'CASUAL_DINING', legalName: '', gstin: '', fssaiNo: '', phone: '' })
  const [outlet, setOutlet] = useState({ name: 'Main', address: '', city: '', stateCode: '36', phone: '', opensAt: '11:00', closesAt: '23:00', invoicePrefix: 'INV' })
  const [tax, setTax] = useState({ ratePct: '5', inclusive: false, splitCgstSgst: true, serviceChargePct: '0' })
  const [categories, setCategories] = useState<string[]>([])
  const [newCat, setNewCat] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [pasting, setPasting] = useState(false)
  const [pasted, setPasted] = useState('')
  const parsed = parseMenu(pasted, categories[0] ?? 'Menu')
  const [staff, setStaff] = useState<StaffRow[]>([])
  const [tables, setTables] = useState({ count: '10', prefix: 'T', seats: '4', areaName: 'Main hall' })

  const validate = (): boolean => {
    const e: Record<string, string> = {}
    if (step === 0 && rest.name.trim().length < 2) e.name = 'Enter the restaurant name'
    if (step === 1) {
      if (!outlet.name.trim()) e.outletName = 'Give this outlet a name'
      if (!/^[A-Z0-9]{1,8}$/.test(outlet.invoicePrefix)) e.invoicePrefix = '1-8 capital letters or digits'
    }
    if (step === 2) {
      const g = gstin.safeParse(rest.gstin.trim().toUpperCase())
      if (!g.success) e.gstin = g.error.issues[0].message
      const r = Number(tax.ratePct)
      if (!(r >= 0 && r <= 28)) e.ratePct = 'Enter a rate between 0 and 28'
      const sc = Number(tax.serviceChargePct)
      if (!(sc >= 0 && sc <= 20)) e.serviceChargePct = 'Between 0 and 20'
    }
    if (step === 4) items.forEach((it, i) => {
      if (!it.name.trim()) e[`item${i}`] = 'Name needed'
      else if (!(Number(it.price) >= 0) || it.price === '') e[`item${i}`] = 'Price needed'
      else if (!it.category) e[`item${i}`] = 'Pick a category'
    })
    if (step === 5) {
      const seen = new Set<string>()
      staff.forEach((s, i) => {
        const u = s.username.trim().toLowerCase()
        if (!s.name.trim() || !/^[a-z0-9._@-]{3,}$/.test(u)) e[`staff${i}`] = 'Name and a username of 3+ letters/digits'
        else if (s.password.length < 6) e[`staff${i}`] = 'Password needs 6+ characters'
        else if (seen.has(u)) e[`staff${i}`] = 'Usernames must be different'
        seen.add(u)
      })
    }
    if (step === 6 && !(Number(tables.count) >= 0 && Number(tables.count) <= 100)) e.tables = 'Between 0 and 100'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const next = () => validate() && setStep((s) => Math.min(s + 1, STEPS.length - 1))

  const finish = async () => {
    setBusy(true)
    try {
      const fresh = await post<Me>('/api/onboarding', {
        restaurant: { ...rest, gstin: rest.gstin.trim().toUpperCase(), currency: 'INR' },
        outlet: { ...outlet, gstin: rest.gstin.trim().toUpperCase(), serviceChargePct: Number(tax.serviceChargePct), roundOff: true },
        tax: { name: `GST ${tax.ratePct}%`, ratePct: Number(tax.ratePct), inclusive: tax.inclusive, splitCgstSgst: tax.splitCgstSgst },
        categories,
        items: items.map((i) => ({ ...i, price: Number(i.price) })),
        staff: staff.map((s) => ({ ...s, username: s.username.trim().toLowerCase() })),
        tables: { prefix: tables.prefix || 'T', count: Number(tables.count), seats: Number(tables.seats) || 4, areaName: tables.areaName },
      })
      setMe(fresh)
      qc.invalidateQueries()
      toast.success('Your restaurant is ready. Print the QR cards and put one on each table.', {
        duration: 20_000, action: { label: 'Print table QR cards', onClick: () => window.open('/print-qr', '_blank') },
      })
      nav('/app', { replace: true })
    } catch (e) {
      toast.error(e instanceof ApiError && e.fields ? Object.values(e.fields)[0] : errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const useSample = () => {
    setCategories(SAMPLE_CATEGORIES)
    setItems(SAMPLE_ITEMS)
    toast.success('Sample menu added. Edit prices to match yours.')
  }

  return (
    <div className="min-h-full">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6"><Logo /><span className="text-sm text-ink-3">Step {step + 1} of {STEPS.length}</span></div>
      </header>
      <div className="mx-auto grid max-w-5xl gap-8 px-6 py-8 md:grid-cols-[200px_1fr]">
        <ol className="hidden space-y-1 md:block">
          {STEPS.map((s, i) => (
            <li key={s} className={cn('flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm', i === step ? 'bg-surface font-medium text-ink shadow-card' : i < step ? 'text-ink-2' : 'text-ink-3')}>
              <span className={cn('flex size-5 items-center justify-center rounded-full text-[11px] font-semibold', i < step ? 'bg-brand text-white' : i === step ? 'bg-ink text-white' : 'bg-ink/10')}>
                {i < step ? <Check className="size-3" /> : i + 1}
              </span>
              {s}
            </li>
          ))}
        </ol>

        <Card className="p-6 sm:p-8">
          {step === 0 && (
            <Step title="Tell us about your restaurant" sub="This appears on bills and receipts.">
              <Field label="Restaurant name" error={errors.name}>{(id) => <Input id={id} value={rest.name} onChange={(e) => setRest({ ...rest, name: e.target.value })} />}</Field>
              <div>
                <p className="mb-2 text-sm font-medium">What kind of place is it?</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {TYPES.map(([v, l]) => (
                    <button key={v} onClick={() => setRest({ ...rest, restaurantType: v })} className={cn('h-12 rounded-lg border px-3 text-sm font-medium', rest.restaurantType === v ? 'border-brand bg-brand-50 text-brand-700 ring-1 ring-brand' : 'border-line hover:border-line-strong')}>{l}</button>
                  ))}
                </div>
              </div>
            </Step>
          )}

          {step === 1 && (
            <Step title="Your first outlet" sub="Have more branches? Add them later in Settings.">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Outlet name" error={errors.outletName}>{(id) => <Input id={id} value={outlet.name} onChange={(e) => setOutlet({ ...outlet, name: e.target.value })} placeholder="e.g. Jubilee Hills" />}</Field>
                <Field label="Phone" optional>{(id) => <Input id={id} inputMode="tel" value={outlet.phone} onChange={(e) => setOutlet({ ...outlet, phone: e.target.value })} />}</Field>
                <Field label="Address" optional className="sm:col-span-2">{(id) => <Input id={id} value={outlet.address} onChange={(e) => setOutlet({ ...outlet, address: e.target.value })} />}</Field>
                <Field label="City" optional>{(id) => <Input id={id} value={outlet.city} onChange={(e) => setOutlet({ ...outlet, city: e.target.value })} />}</Field>
                <Field label="State">{(id) => <Select id={id} value={outlet.stateCode} onChange={(e) => setOutlet({ ...outlet, stateCode: e.target.value })}>{STATES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</Select>}</Field>
                <Field label="Opens at">{(id) => <Input id={id} type="time" value={outlet.opensAt} onChange={(e) => setOutlet({ ...outlet, opensAt: e.target.value })} />}</Field>
                <Field label="Closes at">{(id) => <Input id={id} type="time" value={outlet.closesAt} onChange={(e) => setOutlet({ ...outlet, closesAt: e.target.value })} />}</Field>
                <Field label="Bill number prefix" hint="Bills will be numbered like INV-000001" error={errors.invoicePrefix}>{(id) => <Input id={id} value={outlet.invoicePrefix} onChange={(e) => setOutlet({ ...outlet, invoicePrefix: e.target.value.toUpperCase() })} maxLength={8} />}</Field>
              </div>
            </Step>
          )}

          {step === 2 && (
            <Step title="GST and currency" sub="Prices are in Indian Rupees (₹). Confirm your tax treatment with your accountant; you can change it any time.">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="GSTIN" optional error={errors.gstin} hint="Leave blank if not registered">{(id) => <Input id={id} value={rest.gstin} onChange={(e) => setRest({ ...rest, gstin: e.target.value.toUpperCase() })} maxLength={15} placeholder="36ABCDE1234F1Z5" />}</Field>
                <Field label="Legal / registered name" optional>{(id) => <Input id={id} value={rest.legalName} onChange={(e) => setRest({ ...rest, legalName: e.target.value })} />}</Field>
                <Field label="FSSAI licence no." optional>{(id) => <Input id={id} value={rest.fssaiNo} onChange={(e) => setRest({ ...rest, fssaiNo: e.target.value })} maxLength={20} />}</Field>
              </div>
              <div>
                <p className="mb-2 text-sm font-medium">GST rate on food</p>
                <div className="flex flex-wrap gap-2">
                  {[['5', '5%', 'Most restaurants'], ['18', '18%', 'e.g. in hotels with high room tariff'], ['0', '0%', 'Not GST registered']].map(([v, l, h]) => (
                    <button key={v} onClick={() => setTax({ ...tax, ratePct: v })} className={cn('rounded-lg border px-4 py-2 text-left', tax.ratePct === v ? 'border-brand bg-brand-50 ring-1 ring-brand' : 'border-line hover:border-line-strong')}>
                      <span className="block text-sm font-semibold">{l}</span><span className="block text-xs text-ink-3">{h}</span>
                    </button>
                  ))}
                  <Input aria-label="Custom GST rate" className="h-auto w-24" inputMode="decimal" value={tax.ratePct} onChange={(e) => setTax({ ...tax, ratePct: e.target.value })} />
                </div>
                {errors.ratePct && <p className="mt-1 text-xs text-danger">{errors.ratePct}</p>}
              </div>
              <div className="space-y-3">
                <Switch checked={tax.inclusive} onChange={(v) => setTax({ ...tax, inclusive: v })} label="Menu prices already include GST" />
                <Switch checked={tax.splitCgstSgst} onChange={(v) => setTax({ ...tax, splitCgstSgst: v })} label="Show GST as CGST + SGST on bills" />
              </div>
              <Field label="Service charge on dine-in (%)" hint="Optional; shown separately on the bill. 0 to turn off." error={errors.serviceChargePct} className="max-w-xs">
                {(id) => <Input id={id} inputMode="decimal" value={tax.serviceChargePct} onChange={(e) => setTax({ ...tax, serviceChargePct: e.target.value })} />}
              </Field>
            </Step>
          )}

          {step === 3 && (
            <Step title="Menu categories" sub="Group dishes the way staff look for them." action={<Button variant="subtle" onClick={useSample}><Sparkles />Use a sample Indian menu</Button>}>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <span key={c} className="inline-flex h-9 items-center gap-1 rounded-full border border-line bg-subtle pl-3 pr-1 text-sm">
                    {c}
                    <button aria-label={`Remove ${c}`} onClick={() => setCategories(categories.filter((x) => x !== c))} className="rounded-full p-1 text-ink-3 hover:bg-ink/5 hover:text-ink"><Trash2 className="size-3.5" /></button>
                  </span>
                ))}
                {categories.length === 0 && <p className="text-sm text-ink-3">No categories yet.</p>}
              </div>
              <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); const c = newCat.trim(); if (c && !categories.includes(c)) setCategories([...categories, c]); setNewCat('') }}>
                <Input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="e.g. Tandoor" />
                <Button type="submit"><Plus />Add</Button>
              </form>
            </Step>
          )}

          {step === 4 && (
            <Step title="Menu items" sub="Add your best sellers now; sizes, add-ons and photos can be added from the Menu page." action={<div className="flex gap-2">
              <Button variant="primary" onClick={() => setPasting(true)}><ClipboardPaste />Paste your menu</Button>
              {items.length === 0 && <Button variant="subtle" onClick={useSample}><Sparkles />Use sample menu</Button>}
            </div>}>
              {pasting && (
                <Dialog open onOpenChange={setPasting} title="Paste your menu" size="lg"
                  description="Copy the text from your menu PDF, Word file or a WhatsApp message. Lines with a price become dishes; lines without one become categories."
                  footer={<>
                    <Button onClick={() => setPasting(false)}>Cancel</Button>
                    <Button variant="primary" disabled={!parsed.items.length} onClick={() => {
                      setCategories([...categories, ...parsed.categories.filter((c) => !categories.includes(c))])
                      setItems([...items.filter((i) => i.name.trim()), ...parsed.items])
                      setPasting(false); setPasted('')
                      toast.success(`Added ${parsed.items.length} dishes in ${parsed.categories.length} categories. Check the veg / non-veg marks.`)
                    }}>Add {parsed.items.length || ''} dishes</Button>
                  </>}>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Textarea autoFocus rows={14} value={pasted} onChange={(e) => setPasted(e.target.value)} className="num text-xs"
                      placeholder={'STARTERS\nPaneer Tikka ....... 280\nChicken 65 - Rs. 320\n\nBIRYANI\nVeg Dum Biryani 240'} />
                    <div className="max-h-80 overflow-y-auto rounded-md border border-line bg-subtle p-3 text-sm">
                      {parsed.items.length === 0 ? <p className="text-ink-3">The dishes we find show up here.</p> : parsed.categories.map((c) => (
                        <div key={c} className="mb-3">
                          <p className="eyebrow text-ink-2">{c}</p>
                          {parsed.items.filter((i) => i.category === c).map((i, n) => (
                            <p key={n} className="flex items-center gap-2 py-0.5"><FoodMark type={i.foodType} /><span className="flex-1">{i.name}</span><span className="num">₹{i.price}</span></p>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </Dialog>
              )}
              <div className="space-y-2">
                {items.map((it, i) => (
                  <div key={i}>
                    <div className="grid grid-cols-[1fr_96px_auto] gap-2 sm:grid-cols-[1fr_150px_96px_120px_auto]">
                      <Input aria-label="Dish name" value={it.name} placeholder="Dish name" onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                      <Select aria-label="Category" className="hidden sm:block" value={it.category} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))}>
                        <option value="">Category…</option>{categories.map((c) => <option key={c}>{c}</option>)}
                      </Select>
                      <Input aria-label="Price" inputMode="decimal" value={it.price} placeholder="₹" onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
                      <button onClick={() => setItems(items.map((x, j) => (j === i ? { ...x, foodType: x.foodType === 'VEG' ? 'NON_VEG' : x.foodType === 'NON_VEG' ? 'EGG' : 'VEG' } : x)))}
                        className="hidden h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm sm:flex"><FoodMark type={it.foodType} />{it.foodType === 'VEG' ? 'Veg' : it.foodType === 'EGG' ? 'Egg' : 'Non-veg'}</button>
                      <Button variant="ghost" size="icon" aria-label="Remove dish" onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 /></Button>
                    </div>
                    {errors[`item${i}`] && <p className="mt-1 text-xs text-danger">{errors[`item${i}`]}</p>}
                  </div>
                ))}
              </div>
              <Button onClick={() => setItems([...items, { name: '', category: categories[0] ?? '', price: '', foodType: 'VEG', station: 'KITCHEN' }])} disabled={categories.length === 0}><Plus />Add a dish</Button>
              {categories.length === 0 && <p className="text-xs text-ink-3">Add a category first (previous step).</p>}
            </Step>
          )}

          {step === 5 && (
            <Step title="Staff" sub="Each person gets their own simple screen: waiters see tables, cashiers see billing, the kitchen sees orders.">
              <div className="space-y-2">
                {staff.map((s, i) => (
                  <div key={i}>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_130px_auto]">
                      <Input aria-label="Name" placeholder="Name" value={s.name} onChange={(e) => setStaff(staff.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                      <Input aria-label="Username" placeholder="Username" autoCapitalize="none" value={s.username} onChange={(e) => setStaff(staff.map((x, j) => (j === i ? { ...x, username: e.target.value } : x)))} />
                      <Input aria-label="Password" placeholder="Password" value={s.password} onChange={(e) => setStaff(staff.map((x, j) => (j === i ? { ...x, password: e.target.value } : x)))} />
                      <Select aria-label="Role" value={s.role} onChange={(e) => setStaff(staff.map((x, j) => (j === i ? { ...x, role: e.target.value as StaffRow['role'] } : x)))}>
                        <option value="WAITER">Waiter</option><option value="CASHIER">Cashier</option><option value="KITCHEN">Kitchen</option><option value="MANAGER">Manager</option>
                      </Select>
                      <Button variant="ghost" size="icon" aria-label="Remove" onClick={() => setStaff(staff.filter((_, j) => j !== i))}><Trash2 /></Button>
                    </div>
                    {errors[`staff${i}`] && <p className="mt-1 text-xs text-danger">{errors[`staff${i}`]}</p>}
                  </div>
                ))}
              </div>
              <Button onClick={() => setStaff([...staff, { name: '', username: '', password: '', role: 'WAITER' }])}><Plus />Add a person</Button>
              <p className="text-xs text-ink-3">You can skip this and add staff later from the Staff page.</p>
            </Step>
          )}

          {step === 6 && (
            <Step title="Tables" sub="Waiters will see these as tiles. Rename or rearrange later.">
              <div className="grid max-w-lg gap-4 sm:grid-cols-2">
                <Field label="How many tables?" error={errors.tables}>{(id) => <Input id={id} inputMode="numeric" value={tables.count} onChange={(e) => setTables({ ...tables, count: e.target.value })} />}</Field>
                <Field label="Seats per table">{(id) => <Input id={id} inputMode="numeric" value={tables.seats} onChange={(e) => setTables({ ...tables, seats: e.target.value })} />}</Field>
                <Field label="Label prefix" hint={`Tables will be ${tables.prefix || 'T'}1, ${tables.prefix || 'T'}2…`}>{(id) => <Input id={id} value={tables.prefix} maxLength={6} onChange={(e) => setTables({ ...tables, prefix: e.target.value })} />}</Field>
                <Field label="Seating area" optional>{(id) => <Input id={id} value={tables.areaName} onChange={(e) => setTables({ ...tables, areaName: e.target.value })} />}</Field>
              </div>
            </Step>
          )}

          {step === 7 && (
            <Step title="Ready to take orders" sub="Here's what we'll create.">
              <ul className="divide-y divide-line rounded-lg border border-line text-sm">
                {[
                  ['Restaurant', `${rest.name} · ${TYPES.find((t) => t[0] === rest.restaurantType)?.[1]}`],
                  ['Outlet', `${outlet.name}${outlet.city ? ', ' + outlet.city : ''}`],
                  ['Tax', `GST ${tax.ratePct}% ${tax.inclusive ? 'included in prices' : 'added to bills'}${rest.gstin ? ' · ' + rest.gstin : ''}`],
                  ['Menu', `${categories.length} categories, ${items.length} dishes`],
                  ['Staff', staff.length ? staff.map((s) => `${s.name} (${s.role.toLowerCase()})`).join(', ') : 'Just you for now'],
                  ['Tables', `${tables.count} tables`],
                ].map(([k, v]) => (
                  <li key={k} className="flex gap-4 px-4 py-3"><span className="w-24 shrink-0 text-ink-3">{k}</span><span className="text-ink">{v}</span></li>
                ))}
              </ul>
            </Step>
          )}

          <div className="mt-8 flex items-center justify-between border-t border-line pt-5">
            <Button variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>Back</Button>
            {step < STEPS.length - 1 ? (
              <Button variant="primary" size="lg" onClick={next}>Continue</Button>
            ) : (
              <Button variant="primary" size="lg" onClick={finish} loading={busy}>Start taking orders</Button>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

function Step({ title, sub, action, children }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {sub && <p className="mt-1 max-w-xl text-sm text-ink-3">{sub}</p>}
        </div>
        {action}
      </div>
      <div className="space-y-5">{children}</div>
    </section>
  )
}
