import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Radar, CalendarClock, HeartHandshake, BarChart3, BookOpen, ChefHat, ClipboardList, LayoutDashboard, LogOut, Menu as MenuIcon, MonitorSmartphone, Settings, Smartphone, Table2, Users, X } from 'lucide-react'
import { can, useAuth } from '@/lib/auth'
import type { Perm } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { LiveIndicator, OfflineBanner, OutletPicker, useLogout } from '@/components/Shell'
import { Logo } from '../auth/Logo'

const NAV: { to: string; label: string; icon: typeof LayoutDashboard; perm?: Perm; end?: boolean }[] = [
  { to: '/app', label: 'Live floor', icon: Radar, perm: 'ORDER_TAKE', end: true },
  { to: '/app/overview', label: 'Sales today', icon: LayoutDashboard, perm: 'REPORTS_VIEW' },
  { to: '/app/bookings', label: 'Bookings', icon: CalendarClock, perm: 'ORDER_TAKE' },
  { to: '/app/orders', label: 'Orders', icon: ClipboardList, perm: 'ORDER_VIEW_ALL' },
  { to: '/app/guests', label: 'Guests', icon: HeartHandshake, perm: 'REPORTS_VIEW' },
  { to: '/app/menu', label: 'Menu', icon: BookOpen, perm: 'MENU_MANAGE' },
  { to: '/app/tables', label: 'Tables', icon: Table2, perm: 'SETUP_MANAGE' },
  { to: '/app/staff', label: 'Staff', icon: Users, perm: 'STAFF_MANAGE' },
  { to: '/app/reports', label: 'Reports', icon: BarChart3, perm: 'REPORTS_VIEW' },
  { to: '/app/settings', label: 'Settings', icon: Settings, perm: 'SETUP_MANAGE' },
]
const SCREENS = [
  { to: '/pos', label: 'POS counter', icon: MonitorSmartphone },
  { to: '/waiter', label: 'Waiter app', icon: Smartphone },
  { to: '/kds', label: 'Kitchen display', icon: ChefHat },
]

export function OwnerShell() {
  const me = useAuth((s) => s.me)!
  const logout = useLogout()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  const current = NAV.find((n) => (n.end ? loc.pathname === n.to : loc.pathname.startsWith(n.to)))

  const nav = (
    <nav className="flex h-full flex-col gap-6 p-3">
      <div className="space-y-3 px-2 pt-2">
        <Logo light />
        <div className="rounded-md border border-white/10 bg-white/[0.04] p-2.5">
          <p className="eyebrow truncate text-paper/45">{me.restaurant.name}</p>
          <OutletPicker className="mt-1 w-full border-white/15 bg-transparent text-paper hover:border-white/30 [&>option]:text-ink" />
        </div>
      </div>
      <div className="space-y-0.5">
        {NAV.filter((n) => !n.perm || can(me, n.perm)).map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setOpen(false)}
            className={({ isActive }) => cn('flex h-9 items-center gap-2.5 rounded-sm px-2.5 text-sm font-medium transition-colors', isActive ? 'bg-white/[0.07] text-paper shadow-[inset_3px_0_0_var(--color-accent)]' : 'text-paper/60 hover:bg-white/[0.04] hover:text-paper')}>
            <n.icon className="size-4" />{n.label}
          </NavLink>
        ))}
      </div>
      <div>
        <p className="eyebrow mb-1.5 px-2.5 text-paper/35">Staff screens</p>
        <div className="space-y-0.5">
          {SCREENS.map((n) => (
            <NavLink key={n.to} to={n.to} className="flex h-9 items-center gap-2.5 rounded-sm px-2.5 text-sm font-medium text-paper/60 hover:bg-white/[0.04] hover:text-paper">
              <n.icon className="size-4" />{n.label}
            </NavLink>
          ))}
        </div>
      </div>
      <div className="mt-auto flex items-center gap-2 border-t border-white/10 px-2.5 pt-3">
        <div className="flex size-8 items-center justify-center rounded-sm bg-accent text-sm font-bold text-ink">{me.name.slice(0, 1)}</div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-paper">{me.name}</p>
          <p className="text-xs text-paper/45">{me.role === 'OWNER' ? 'Owner' : 'Manager'}</p>
        </div>
        <Button variant="ghost" size="iconSm" onClick={logout} aria-label="Log out" className="text-paper/60 hover:bg-white/10 hover:text-paper"><LogOut /></Button>
      </div>
    </nav>
  )

  return (
    <div className="flex h-full">
      <aside className="hidden w-60 shrink-0 bg-ink lg:block">{nav}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-ink/30" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-ink shadow-pop">{nav}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-ink/15 bg-canvas px-4 lg:px-8">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X /> : <MenuIcon />}</Button>
          <h1 className="flex-1 text-lg font-bold">{current?.label}</h1>
          <LiveIndicator />
        </header>
        <OfflineBanner />
        <main className="min-h-0 flex-1 overflow-y-auto">
          <TrialBanner trialEndsAt={me.restaurant.trialEndsAt} />
          <div className="mx-auto max-w-7xl px-4 py-6 lg:px-8"><Outlet /></div>
        </main>
      </div>
    </div>
  )
}

/** Self-service sign-ups run on a 14-day trial; shown to the owner until it's converted. */
function TrialBanner({ trialEndsAt }: { trialEndsAt?: string }) {
  if (!trialEndsAt) return null
  const days = Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / 86_400_000)
  return (
    <div className={cn('flex flex-wrap items-center justify-center gap-x-3 px-4 py-2 text-center text-sm', days <= 3 ? 'bg-danger text-white' : 'bg-accent text-ink')}>
      <span className="font-semibold">{days > 0 ? `Free trial: ${days} day${days === 1 ? '' : 's'} left` : 'Your free trial has ended'}</span>
      <a href="/#demo" className="underline underline-offset-4">Talk to us to keep going</a>
    </div>
  )
}
