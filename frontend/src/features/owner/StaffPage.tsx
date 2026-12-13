import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, Plus, Users } from 'lucide-react'
import { toast } from 'sonner'
import { get, post, put, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { dateTime } from '@/lib/format'
import type { Perm, Role, Staff, Station } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select, Switch } from '@/components/ui/form'
import { Badge, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/misc'

const ROLES: { role: Exclude<Role, 'OWNER'>; label: string; desc: string }[] = [
  { role: 'WAITER', label: 'Waiter / Captain', desc: 'Tables, taking orders, sending to kitchen, asking for the bill' },
  { role: 'CASHIER', label: 'Cashier', desc: 'Billing counter, payments, receipts, day close' },
  { role: 'KITCHEN', label: 'Kitchen', desc: 'Kitchen display only' },
  { role: 'MANAGER', label: 'Manager', desc: 'Everything except restaurant setup' },
]
const EXTRAS: { perm: Perm; label: string }[] = [
  { perm: 'DISCOUNT_APPLY', label: 'Give discounts' },
  { perm: 'ORDER_ITEM_REMOVE', label: 'Remove items the kitchen already has' },
  { perm: 'ORDER_CANCEL', label: 'Cancel orders sent to the kitchen' },
  { perm: 'TABLE_TRANSFER', label: 'Move orders between tables' },
  { perm: 'BILL_EDIT', label: 'Change a bill after it is printed' },
  { perm: 'REFUND', label: 'Record refunds' },
  { perm: 'BILL_SETTLE', label: 'Take payments' },
  { perm: 'ORDER_VIEW_ALL', label: 'See order history' },
  { perm: 'REPORTS_VIEW', label: 'See sales reports' },
  { perm: 'MENU_MANAGE', label: 'Edit the menu' },
]
const roleLabel = (r: Role) => (r === 'OWNER' ? 'Owner' : ROLES.find((x) => x.role === r)!.label)

export function StaffPage() {
  const q = useQuery({ queryKey: ['staff'], queryFn: () => get<Staff[]>('/api/staff') })
  const [edit, setEdit] = useState<Staff | 'new' | null>(null)
  const [pw, setPw] = useState<Staff | null>(null)
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return (
    <div className="space-y-4">
      <Button variant="primary" onClick={() => setEdit('new')}><Plus />Add staff</Button>
      <Card className="overflow-hidden">
        {!q.data ? <div className="space-y-2 p-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div> : q.data.length === 0 ? <EmptyState icon={<Users />} title="No staff yet" /> : (
          <ul className="divide-y divide-line">
            {q.data.map((s) => (
              <li key={s.id} className={cn('flex flex-wrap items-center gap-3 px-4 py-3', !s.active && 'opacity-60')}>
                <div className="flex size-9 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">{s.name.slice(0, 1)}</div>
                <button className="min-w-40 flex-1 text-left" onClick={() => s.role !== 'OWNER' && setEdit(s)} disabled={s.role === 'OWNER'}>
                  <p className="text-sm font-medium">{s.name} {!s.active && <span className="text-xs text-danger">(deactivated)</span>}</p>
                  <p className="text-xs text-ink-3">{s.username}{s.lastLoginAt ? ` · last in ${dateTime(s.lastLoginAt)}` : ' · never signed in'}</p>
                </button>
                <Badge tone={s.role === 'OWNER' ? 'solidGreen' : 'neutral'}>{roleLabel(s.role)}</Badge>
                {s.extraPermissions.length > 0 && <Badge tone="blue">+{s.extraPermissions.length} extra</Badge>}
                {s.role !== 'OWNER' && <Button variant="ghost" size="sm" onClick={() => setPw(s)}><KeyRound />Password</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {edit && <StaffDialog staff={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
      {pw && <PasswordDialog staff={pw} onClose={() => setPw(null)} />}
    </div>
  )
}

function StaffDialog({ staff, onClose }: { staff?: Staff; onClose: () => void }) {
  const me = useAuth((s) => s.me)!
  const qc = useQueryClient()
  const [f, setF] = useState({
    name: staff?.name ?? '', username: staff?.username ?? '', phone: staff?.phone ?? '', password: '',
    role: (staff?.role ?? 'WAITER') as Exclude<Role, 'OWNER'>, extraPermissions: staff?.extraPermissions ?? [],
    kitchenStation: staff?.kitchenStation ?? '', outletIds: staff?.outletIds ?? me.outlets.map((o) => o.id).slice(0, 1), active: staff?.active ?? true,
  })
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, password: f.password || null, kitchenStation: f.kitchenStation || null, phone: f.phone || null }
      return staff ? put(`/api/staff/${staff.id}`, body) : post('/api/staff', body)
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['staff'] }); toast.success(staff ? 'Saved' : `${f.name} can now sign in as ${f.username}`); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const roleDefaults: Record<string, Perm[]> = { WAITER: ['ORDER_TAKE'], CASHIER: ['ORDER_TAKE', 'ORDER_VIEW_ALL', 'BILL_SETTLE'], KITCHEN: ['KITCHEN_OPERATE'], MANAGER: EXTRAS.map((e) => e.perm) }
  const valid = f.name.trim() && /^[A-Za-z0-9._@-]{3,}$/.test(f.username) && (staff || f.password.length >= 6) && f.outletIds.length > 0
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={staff ? `Edit ${staff.name}` : 'Add staff'} size="lg"
      footer={<Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>{staff ? 'Save' : 'Add person'}</Button>}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
          <Field label="Phone" optional>{(id) => <Input id={id} inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}</Field>
          <Field label="Username" hint="Used to sign in. Letters, digits, dot or dash.">{(id) => <Input id={id} autoCapitalize="none" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase() })} />}</Field>
          {!staff && <Field label="Password" hint="At least 6 characters">{(id) => <Input id={id} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>}
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Role</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {ROLES.map((r) => (
              <button key={r.role} onClick={() => setF({ ...f, role: r.role })} className={cn('rounded-lg border px-3 py-2.5 text-left', f.role === r.role ? 'border-brand bg-brand-50 ring-1 ring-brand' : 'border-line hover:border-line-strong')}>
                <span className="block text-sm font-medium">{r.label}</span><span className="block text-xs text-ink-3">{r.desc}</span>
              </button>
            ))}
          </div>
        </div>
        {f.role === 'KITCHEN' && (
          <Field label="Default kitchen screen" className="max-w-xs">{(id) => (
            <Select id={id} value={f.kitchenStation} onChange={(e) => setF({ ...f, kitchenStation: e.target.value as Station })}>
              <option value="">All stations</option><option value="KITCHEN">Kitchen</option><option value="GRILL">Grill / Tandoor</option><option value="BEVERAGE">Beverage</option><option value="DESSERT">Dessert</option>
            </Select>
          )}</Field>
        )}
        {f.role !== 'MANAGER' && (
          <div>
            <p className="text-sm font-medium">Extra permissions</p>
            <p className="mb-2 text-xs text-ink-3">Allow this person to do more than their role normally can.</p>
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {EXTRAS.filter((e) => !roleDefaults[f.role].includes(e.perm)).map((e) => (
                <Switch key={e.perm} checked={f.extraPermissions.includes(e.perm)} label={e.label}
                  onChange={(on) => setF({ ...f, extraPermissions: on ? [...f.extraPermissions, e.perm] : f.extraPermissions.filter((p) => p !== e.perm) })} />
              ))}
            </div>
          </div>
        )}
        {me.outlets.length > 1 && (
          <div>
            <p className="mb-2 text-sm font-medium">Works at</p>
            <div className="flex flex-wrap gap-2">
              {me.outlets.map((o) => {
                const on = f.outletIds.includes(o.id)
                return <button key={o.id} onClick={() => setF({ ...f, outletIds: on ? f.outletIds.filter((x) => x !== o.id) : [...f.outletIds, o.id] })} className={cn('h-9 rounded-full border px-3 text-sm', on ? 'border-brand bg-brand-50 text-brand-700' : 'border-line text-ink-2')}>{o.name}</button>
              })}
            </div>
          </div>
        )}
        {staff && <Switch checked={f.active} onChange={(v) => setF({ ...f, active: v })} label={f.active ? 'Can sign in' : 'Deactivated: signed out everywhere'} />}
      </div>
    </Dialog>
  )
}

function PasswordDialog({ staff, onClose }: { staff: Staff; onClose: () => void }) {
  const [pw, setPw] = useState('')
  const save = useMutation({ mutationFn: () => post(`/api/staff/${staff.id}/password`, { password: pw }), onSuccess: () => { toast.success('Password changed. They must sign in again.'); onClose() }, onError: (e) => toast.error(errorMessage(e)) })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`New password for ${staff.name}`} size="sm"
      footer={<Button variant="primary" disabled={pw.length < 6} loading={save.isPending} onClick={() => save.mutate()}>Set password</Button>}>
      <Field label="Password" hint="At least 6 characters. Share it with them in person.">{(id) => <Input id={id} value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />}</Field>
    </Dialog>
  )
}
