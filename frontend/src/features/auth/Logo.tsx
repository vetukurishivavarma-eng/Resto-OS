import { cn } from '@/lib/utils'

/** Mark: a kitchen order chit (KOT) with a torn bottom edge and a turmeric line. Original, code-drawn. */
export function Logo({ light, className }: { light?: boolean; className?: string }) {
  const chit = light ? '#F6F1E7' : '#1B1915'
  const ink = light ? '#1B1915' : '#F6F1E7'
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <path d="M6 3h20v23l-2.5 3-2.5-3-2.5 3-2.5-3-2.5 3-2.5-3-2.5 3L6 26z" fill={chit} />
        <rect x="10" y="8" width="12" height="2.6" fill="#E2A11B" />
        <rect x="10" y="13.5" width="9" height="2" fill={ink} opacity=".75" />
        <rect x="10" y="18" width="12" height="2" fill={ink} opacity=".75" />
      </svg>
      <span className={cn('text-[17px] font-bold tracking-tight', light ? 'text-paper' : 'text-ink')}>Resto<span className="text-accent">OS</span></span>
    </span>
  )
}
