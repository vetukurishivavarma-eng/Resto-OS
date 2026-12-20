import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { post, errorMessage, ApiError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { Tokens } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/form'
import { Logo } from './Logo'

const schema = z.object({
  restaurantName: z.string().trim().min(2, 'Enter the restaurant name'),
  ownerName: z.string().trim().min(2, 'Enter your name'),
  username: z.string().trim().min(3, 'At least 3 characters').regex(/^[A-Za-z0-9._@-]+$/, 'Letters, digits, dot, dash or @ only'),
  password: z.string().min(8, 'At least 8 characters'),
})
type Form = z.infer<typeof schema>

export function SignupPage() {
  const setTokens = useAuth((s) => s.setTokens)
  const nav = useNavigate()
  const form = useForm<Form>({ resolver: zodResolver(schema) })
  const err = form.formState.errors

  const onSubmit = form.handleSubmit(async (v) => {
    try {
      setTokens(await post<Tokens>('/api/auth/signup', v))
      nav('/setup', { replace: true })
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) form.setError('username', { message: e.message })
      else toast.error(errorMessage(e))
    }
  })

  return (
    <div className="flex min-h-full flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm">
        <Logo className="mb-8" />
        <h1 className="text-2xl font-semibold tracking-tight">Create your restaurant</h1>
        <p className="mt-1 text-sm text-ink-3">Free for 14 days, no card. Paste your menu, print your table QR cards, and you’re taking orders tonight.</p>
        <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
          <Field label="Restaurant name" error={err.restaurantName?.message}>{(id) => <Input id={id} {...form.register('restaurantName')} aria-invalid={!!err.restaurantName} />}</Field>
          <Field label="Your name" error={err.ownerName?.message}>{(id) => <Input id={id} autoComplete="name" {...form.register('ownerName')} aria-invalid={!!err.ownerName} />}</Field>
          <Field label="Username" hint="Your phone number or email works well" error={err.username?.message}>{(id) => <Input id={id} autoCapitalize="none" autoComplete="username" {...form.register('username')} aria-invalid={!!err.username} />}</Field>
          <Field label="Password" error={err.password?.message}>{(id) => <Input id={id} type="password" autoComplete="new-password" {...form.register('password')} aria-invalid={!!err.password} />}</Field>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={form.formState.isSubmitting}>Continue to setup</Button>
        </form>
        <p className="mt-4 text-center text-sm text-ink-3">Already have an account? <Link to="/login" className="font-medium text-brand hover:underline">Sign in</Link></p>
      </div>
    </div>
  )
}
