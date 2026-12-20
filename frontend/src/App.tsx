import { useEffect, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { get } from './lib/api'
import { homeFor, useAuth } from './lib/auth'
import { useLiveUpdates } from './lib/live'
import type { Me, Role } from './lib/types'
import { Skeleton } from './components/ui/misc'
import { LoginPage } from './features/auth/LoginPage'
import { SignupPage } from './features/auth/SignupPage'
import { SetupWizard } from './features/setup/SetupWizard'
import { OwnerShell } from './features/owner/OwnerShell'
import { OverviewPage } from './features/owner/OverviewPage'
import { FloorPage } from './features/owner/FloorPage'
import { GuestTablePage } from './features/guest/GuestTablePage'
import { OnlineOrderPage, OnlineTrackPage } from './features/guest/OnlineOrderPage'
import { LandingPage } from './features/landing/LandingPage'
import { BookingsPage } from './features/owner/BookingsPage'
import { GuestsPage } from './features/owner/GuestsPage'
import { TableQrPrintPage } from './features/owner/TableQrPrintPage'
import { OrdersPage } from './features/owner/OrdersPage'
import { MenuPage } from './features/owner/MenuPage'
import { TablesPage } from './features/owner/TablesPage'
import { StaffPage } from './features/owner/StaffPage'
import { ReportsPage } from './features/owner/ReportsPage'
import { SettingsPage } from './features/owner/SettingsPage'
import { PosPage } from './features/pos/PosPage'
import { ReceiptPrintPage } from './features/pos/ReceiptPrintPage'
import { WaiterHome } from './features/waiter/WaiterHome'
import { WaiterTable } from './features/waiter/WaiterTable'
import { KdsPage } from './features/kitchen/KdsPage'

const MANAGERS: Role[] = ['OWNER', 'MANAGER']

/** Requires a session; refreshes /me so role or permission changes apply without re-login. */
function Authed({ children }: { children: ReactNode }) {
  const token = useAuth((s) => s.accessToken)
  const me = useAuth((s) => s.me)
  const setMe = useAuth((s) => s.setMe)
  const loc = useLocation()
  const meQ = useQuery({ queryKey: ['me'], queryFn: () => get<Me>('/api/auth/me'), enabled: !!token, staleTime: 60_000 })
  useEffect(() => { if (meQ.data) setMe(meQ.data) }, [meQ.data, setMe])
  useLiveUpdates()

  if (!token || !me) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  if (!me.restaurant.onboardingComplete && loc.pathname !== '/setup') {
    return me.role === 'OWNER' ? <Navigate to="/setup" replace /> : <NotReady />
  }
  return <>{children}</>
}

function RoleGate({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const me = useAuth((s) => s.me)!
  return roles.includes(me.role) ? <>{children}</> : <Navigate to={homeFor(me.role)} replace />
}

function NotReady() {
  return <div className="flex h-full items-center justify-center p-8 text-center text-ink-2">The owner hasn't finished setting up the restaurant yet.</div>
}

/** Visitors get the product page; signed-in staff go straight to work. */
function Landing() {
  const me = useAuth((s) => s.me)
  return me ? <Navigate to={homeFor(me.role)} replace /> : <LandingPage />
}

function Home() {
  const me = useAuth((s) => s.me)
  if (!me) return <Navigate to="/login" replace />
  return <Navigate to={homeFor(me.role)} replace />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/" element={<Landing />} />
      <Route path="/t/:token" element={<GuestTablePage />} />
      <Route path="/o/:token" element={<OnlineOrderPage />} />
      <Route path="/o/:token/order/:id" element={<OnlineTrackPage />} />
      <Route path="/print-qr" element={<Authed><RoleGate roles={MANAGERS}><TableQrPrintPage /></RoleGate></Authed>} />
      <Route path="/setup" element={<Authed><RoleGate roles={['OWNER']}><SetupWizard /></RoleGate></Authed>} />
      <Route path="/app" element={<Authed><RoleGate roles={MANAGERS}><OwnerShell /></RoleGate></Authed>}>
        <Route index element={<FloorPage />} />
        <Route path="overview" element={<OverviewPage />} />
        <Route path="bookings" element={<BookingsPage />} />
        <Route path="guests" element={<GuestsPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route path="menu" element={<MenuPage />} />
        <Route path="tables" element={<TablesPage />} />
        <Route path="staff" element={<StaffPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="/pos" element={<Authed><RoleGate roles={['OWNER', 'MANAGER', 'CASHIER']}><PosPage /></RoleGate></Authed>} />
      <Route path="/print/:orderId" element={<Authed><ReceiptPrintPage /></Authed>} />
      <Route path="/waiter" element={<Authed><RoleGate roles={['OWNER', 'MANAGER', 'WAITER', 'CASHIER']}><WaiterHome /></RoleGate></Authed>} />
      <Route path="/waiter/table/:tableId" element={<Authed><RoleGate roles={['OWNER', 'MANAGER', 'WAITER', 'CASHIER']}><WaiterTable /></RoleGate></Authed>} />
      <Route path="/kds" element={<Authed><RoleGate roles={['OWNER', 'MANAGER', 'KITCHEN']}><KdsPage /></RoleGate></Authed>} />
      <Route path="*" element={<Home />} />
    </Routes>
  )
}

export function PageLoading() {
  return (
    <div className="space-y-3 p-6">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  )
}
