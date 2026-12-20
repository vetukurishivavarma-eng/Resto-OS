import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ChefHat, ClipboardList, LayoutDashboard, MonitorSmartphone } from 'lucide-react'
import { toast } from 'sonner'
import { post, errorMessage } from '@/lib/api'
import { homeFor, useAuth } from '@/lib/auth'
import type { Tokens } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/form'
import { Logo } from './Logo'

const schema = z.object({ username: z.string().min(1, 'Enter your username'), password: z.string().min(1, 'Enter your password') })

const DEMO = [
  { user: 'demo.owner', label: 'Owner', hint: 'Dashboard, menu, staff, reports', icon: LayoutDashboard },
  { user: 'demo.cashier', label: 'Cashier', hint: 'Fast billing counter', icon: MonitorSmartphone },
  { user: 'demo.waiter', label: 'Waiter', hint: 'Tables and orders on a phone', icon: ClipboardList },
  { user: 'demo.kitchen', label: 'Kitchen', hint: 'Live order screen', icon: ChefHat },
]

export function LoginPage() {
  const { accessToken, me, setTokens } = useAuth()
  const nav = useNavigate()
  const [demoBusy, setDemoBusy] = useState<string>()
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { username: '', password: '' } })

  if (accessToken && me) return <Navigate to={homeFor(me.role)} replace />

  const signIn = async (username: string, password: string) => {
    const t = await post<Tokens>('/api/auth/login', { username, password })
    setTokens(t)
    nav(t.user.restaurant.onboardingComplete ? homeFor(t.user.role) : '/setup', { replace: true })
  }

  const onSubmit = form.handleSubmit(async (v) => {
    try { await signIn(v.username, v.password) } catch (e) { toast.error(errorMessage(e)) }
  })

  const demo = async (user: string) => {
    setDemoBusy(user)
    try { await signIn(user, 'demo1234') } catch (e) { toast.error(errorMessage(e)) } finally { setDemoBusy(undefined) }
  }

  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_minmax(460px,40%)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-ink p-12 text-paper lg:flex">
        <Logo light />
        <div className="flex items-end gap-12">
          <div className="max-w-sm">
            <p className="eyebrow text-accent">For Indian restaurants</p>
            <h1 className="mt-3 text-[42px] leading-[1.05] font-bold">Table to kitchen to bill. One screen each.</h1>
            <p className="mt-4 text-paper/60">Orders print on the kitchen screen the moment they're taken. GST adds itself. The owner sees today's numbers as they happen.</p>
          </div>
          <Chit />
        </div>
        <p className="eyebrow text-paper/35">GST ready · Phones, tablets, counters · Works on bad Wi-Fi</p>
      </aside>

      <main className="flex flex-col justify-center px-6 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h2 className="text-3xl font-bold">Sign in</h2>
          <p className="mt-1 text-sm text-ink-3">Use the username your manager gave you.</p>
          <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
            <Field label="Username" error={form.formState.errors.username?.message}>
              {(id) => <Input id={id} autoComplete="username" autoCapitalize="none" className="h-12 text-base" {...form.register('username')} aria-invalid={!!form.formState.errors.username} />}
            </Field>
            <Field label="Password" error={form.formState.errors.password?.message}>
              {(id) => <Input id={id} type="password" autoComplete="current-password" className="h-12 text-base" {...form.register('password')} aria-invalid={!!form.formState.errors.password} />}
            </Field>
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={form.formState.isSubmitting}>Sign in</Button>
          </form>
          <p className="mt-4 text-center text-sm text-ink-3">
            New restaurant? <Link to="/signup" className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4">Create an account</Link>
          </p>

          <div className="mt-10 border-t border-dashed border-line-strong pt-6">
            <p className="eyebrow text-ink-2">Try the demo restaurant</p>
            <p className="mt-0.5 text-xs text-ink-3">Spice Route Kitchen, with a sample menu, tables and a week of orders. Pick a screen:</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {DEMO.map((d) => (
                <button key={d.user} onClick={() => demo(d.user)} disabled={!!demoBusy}
                  className="flex items-start gap-2.5 rounded-md border border-line-strong bg-surface px-3 py-2.5 text-left transition-colors hover:border-ink hover:bg-brand-50 disabled:opacity-60">
                  <d.icon className="mt-0.5 size-4 shrink-0 text-ink" />
                  <span>
                    <span className="block text-sm font-medium">{demoBusy === d.user ? 'Opening…' : d.label}</span>
                    <span className="block text-[11px] leading-tight text-ink-3">{d.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}

/** A printed kitchen order chit: shows what the product does without a stock illustration. */
function Chit() {
  const lines: [number, string, string][] = [[2, 'Paneer Tikka', 'Tandoor'], [1, 'Chicken Dum Biryani', 'Full'], [3, 'Butter Naan', ''], [2, 'Masala Chai', 'Less sugar']]
  return (
    <div className="w-64 shrink-0 -rotate-2 text-ink shadow-[0_30px_60px_-20px_rgb(0_0_0/0.6)]" aria-hidden>
      <div className="bg-paper px-5 pt-5 pb-4 font-mono text-[12px]">
        <div className="flex justify-between font-bold"><span>KOT 0142</span><span>19:42</span></div>
        <div className="mt-1 flex justify-between text-ink-3"><span>Table T4 · 4 guests</span><span>Ravi</span></div>
        <div className="my-3 border-t border-dashed border-ink/30" />
        <ul className="space-y-2">
          {lines.map(([q, n, note]) => (
            <li key={n}>
              <div className="flex gap-2 font-semibold"><span>{q}×</span><span>{n}</span></div>
              {note && <div className="pl-6 text-ink-3">— {note}</div>}
            </li>
          ))}
        </ul>
        <div className="my-3 border-t border-dashed border-ink/30" />
        <div className="flex items-center justify-between"><span className="bg-accent px-1.5 py-0.5 font-bold">RUSH</span><span className="text-ink-3">Hot station</span></div>
      </div>
      <div className="perforated text-paper" />
    </div>
  )
}
