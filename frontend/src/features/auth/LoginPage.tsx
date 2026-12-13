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
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-brand-700 p-12 text-white lg:flex">
        <Logo light />
        <div className="max-w-md">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">Run the floor, the kitchen and the counter from one place.</h1>
          <p className="mt-4 text-base text-white/70">Orders go straight to the kitchen screen. Bills add up GST for you. Owners see the day's numbers as they happen.</p>
        </div>
        <p className="text-sm text-white/50">Made for Indian restaurants · GST ready · Works on phones, tablets and counters</p>
        <div aria-hidden className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full border-[48px] border-white/[0.04]" />
      </aside>

      <main className="flex flex-col justify-center px-6 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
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
            New restaurant? <Link to="/signup" className="font-medium text-brand hover:underline">Create an account</Link>
          </p>

          <div className="mt-10 rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="text-sm font-medium">Try the demo restaurant</p>
            <p className="mt-0.5 text-xs text-ink-3">Spice Route Kitchen, with a sample menu, tables and a week of orders. Pick a screen:</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {DEMO.map((d) => (
                <button key={d.user} onClick={() => demo(d.user)} disabled={!!demoBusy}
                  className="flex items-start gap-2.5 rounded-lg border border-line px-3 py-2.5 text-left transition-colors hover:border-brand hover:bg-brand-50 disabled:opacity-60">
                  <d.icon className="mt-0.5 size-4 shrink-0 text-brand" />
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
