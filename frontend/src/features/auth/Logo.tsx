import { cn } from '@/lib/utils'

export function Logo({ light, className }: { light?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 64 64" className="size-8" aria-hidden>
        <rect width="64" height="64" rx="14" fill={light ? '#F6F4EF' : '#2F6B4F'} />
        <path d="M20 44V20h13a8 8 0 0 1 0 16h-6l9 8" fill="none" stroke={light ? '#1F4B37' : '#F6F4EF'} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className={cn('text-[17px] font-semibold tracking-tight', light ? 'text-white' : 'text-ink')}>RestaurantOS</span>
    </span>
  )
}
