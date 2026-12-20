import { type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, LogOut, Wifi, WifiOff } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useLiveStatus } from '@/lib/live'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { Select } from './ui/form'

export function useLogout() {
  const qc = useQueryClient()
  const nav = useNavigate()
  return async () => {
    const rt = useAuth.getState().refreshToken
    useAuth.getState().clear()
    qc.clear()
    nav('/login', { replace: true })
    api('POST', '/api/auth/logout', { refreshToken: rt }).catch(() => {})
  }
}

export function LiveIndicator({ dark, className }: { dark?: boolean; className?: string }) {
  const { status, online } = useLiveStatus()
  const state = !online ? 'offline' : status
  const label = state === 'live' ? 'Live' : state === 'connecting' ? 'Connecting' : 'Offline'
  return (
    <span
      title={state === 'offline' ? 'No connection. New orders cannot be sent until it returns.' : 'Updates arrive instantly'}
      className={cn('num inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-[11px] font-semibold uppercase tracking-wider',
        state === 'live' ? (dark ? 'bg-white/10 text-[#9DCB8F]' : 'bg-ok-50 text-ok')
          : state === 'connecting' ? (dark ? 'bg-white/10 text-accent' : 'bg-warn-50 text-warn')
            : (dark ? 'bg-red-500/20 text-red-300' : 'bg-danger-50 text-danger'), className)}
    >
      {state === 'offline' ? <WifiOff className="size-3.5" /> : state === 'live' ? <span className="relative flex size-2"><span className="absolute inset-0 animate-ping rounded-full bg-current opacity-50" /><span className="size-2 rounded-full bg-current" /></span> : <Wifi className="size-3.5" />}
      {label}
    </span>
  )
}

export function OfflineBanner() {
  const online = useLiveStatus((s) => s.online)
  if (online) return null
  return (
    <div className="no-print bg-danger px-4 py-2 text-center text-sm font-medium text-white">
      You're offline. Orders and payments can't be saved until the connection is back.
    </div>
  )
}

export function OutletPicker({ className }: { className?: string }) {
  const me = useAuth((s) => s.me)
  const outletId = useAuth((s) => s.outletId)
  const setOutlet = useAuth((s) => s.setOutlet)
  const qc = useQueryClient()
  if (!me || me.outlets.length < 2) return <span className={cn('truncate text-sm text-ink-2', className)}>{me?.outlets[0]?.name}</span>
  return (
    <Select aria-label="Outlet" className={cn('h-9', className)} value={outletId} onChange={(e) => { setOutlet(e.target.value); qc.invalidateQueries() }}>
      {me.outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </Select>
  )
}

/** Minimal header for POS / waiter / kitchen screens. */
export function StaffBar({ title, children, dark }: { title: ReactNode; children?: ReactNode; dark?: boolean }) {
  const me = useAuth((s) => s.me)
  const logout = useLogout()
  const isManager = me?.role === 'OWNER' || me?.role === 'MANAGER'
  return (
    <header className={cn('no-print flex h-14 shrink-0 items-center gap-3 border-b px-3 sm:px-4', dark ? 'border-white/10 bg-ink text-paper' : 'border-ink/15 bg-surface')}>
      {isManager && (
        <Button asChild variant="ghost" size="iconSm" className={dark ? 'text-white/70 hover:bg-white/10 hover:text-white' : ''}>
          <Link to="/app" aria-label="Back to console"><ArrowLeft /></Link>
        </Button>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 truncate text-[15px] font-semibold">{title}</div>
      </div>
      {children}
      <LiveIndicator dark={dark} className="hidden sm:inline-flex" />
      <span className={cn('hidden truncate text-sm md:block', dark ? 'text-white/60' : 'text-ink-3')}>{me?.name}</span>
      <Button variant="ghost" size="iconSm" onClick={logout} aria-label="Log out" className={dark ? 'text-white/70 hover:bg-white/10 hover:text-white' : ''}><LogOut /></Button>
    </header>
  )
}
