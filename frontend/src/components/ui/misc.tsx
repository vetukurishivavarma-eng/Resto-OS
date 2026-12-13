import type { HTMLAttributes, ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { FoodType } from '@/lib/types'

export function Card({ className, ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-xl border border-line bg-surface shadow-card', className)} {...p} />
}

export function CardHeader({ title, description, action, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-4 px-5 pt-4 pb-3', className)}>
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {description ? <p className="mt-0.5 text-xs text-ink-3">{description}</p> : null}
      </div>
      {action}
    </div>
  )
}

const tones = {
  neutral: 'bg-ink/5 text-ink-2',
  green: 'bg-brand-50 text-brand-700',
  amber: 'bg-warn-50 text-warn',
  red: 'bg-danger-50 text-danger',
  blue: 'bg-info-50 text-info',
  solidGreen: 'bg-brand text-white',
} as const
export type Tone = keyof typeof tones

export function Badge({ tone = 'neutral', className, children, dot }: { tone?: Tone; className?: string; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone], className)}>
      {dot ? <span className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-ink/[0.06]', className)} />
}

export function EmptyState({ icon, title, body, action, className }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      {icon ? <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-ink/5 text-ink-3 [&_svg]:size-5">{icon}</div> : null}
      <p className="text-sm font-medium text-ink">{title}</p>
      {body ? <p className="mt-1 max-w-sm text-sm text-ink-3">{body}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="m-4 rounded-xl border border-danger/20 bg-danger-50 px-4 py-3 text-sm text-danger">
      {error instanceof Error ? error.message : 'Could not load this.'}
      {onRetry ? <button onClick={onRetry} className="ml-2 font-medium underline underline-offset-2">Try again</button> : null}
    </div>
  )
}

/** Indian food-type mark: green square for veg, brown triangle for non-veg, amber for egg. */
export function FoodMark({ type, className }: { type: FoodType; className?: string }) {
  const color = type === 'VEG' ? '#2E7D32' : type === 'EGG' ? '#C77D0A' : '#8B3A1E'
  return (
    <span title={type === 'VEG' ? 'Veg' : type === 'EGG' ? 'Egg' : 'Non-veg'} className={cn('inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border-[1.5px]', className)} style={{ borderColor: color }}>
      {type === 'NON_VEG' ? (
        <span className="size-0 border-x-[3.5px] border-b-[6px] border-x-transparent" style={{ borderBottomColor: color }} />
      ) : (
        <span className="size-1.5 rounded-full" style={{ background: color }} />
      )}
    </span>
  )
}

export function Stepper({ value, onChange, min = 1, max = 99, size = 'md' }: { value: number; onChange: (v: number) => void; min?: number; max?: number; size?: 'md' | 'lg' }) {
  const b = size === 'lg' ? 'size-12 [&_svg]:size-5' : 'size-8 [&_svg]:size-4'
  return (
    <div className="inline-flex items-center rounded-lg border border-line bg-surface shadow-card">
      <button type="button" aria-label="Less" className={cn('flex items-center justify-center rounded-l-lg text-ink-2 hover:bg-subtle disabled:opacity-40', b)} disabled={value <= min} onClick={() => onChange(value - 1)}><Minus /></button>
      <span className={cn('num min-w-8 text-center font-semibold', size === 'lg' ? 'text-lg' : 'text-sm')}>{value}</span>
      <button type="button" aria-label="More" className={cn('flex items-center justify-center rounded-r-lg text-ink-2 hover:bg-subtle disabled:opacity-40', b)} disabled={value >= max} onClick={() => onChange(value + 1)}><Plus /></button>
    </div>
  )
}

export function Stat({ label, value, sub, className }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <Card className={cn('px-5 py-4', className)}>
      <p className="text-xs font-medium text-ink-3">{label}</p>
      <p className="num mt-1.5 text-2xl font-semibold tracking-tight text-ink">{value}</p>
      {sub ? <div className="mt-1 text-xs text-ink-3">{sub}</div> : null}
    </Card>
  )
}
