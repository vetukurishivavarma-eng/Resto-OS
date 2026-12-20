import { useQuery } from '@tanstack/react-query'
import { get } from './api'
import { useAuth } from './auth'
import type { Area, FloorTable, Menu, Order, Outlet, TableCall } from './types'

export const useMenu = () => useQuery({ queryKey: ['menu'], queryFn: () => get<Menu>('/api/menu'), staleTime: 60_000 })

export function useCurrentOutlet() {
  const outletId = useAuth((s) => s.outletId)
  const q = useQuery({ queryKey: ['outlets'], queryFn: () => get<Outlet[]>('/api/outlets'), staleTime: 5 * 60_000 })
  return q.data?.find((o) => o.id === outletId)
}

export const useFloor = () => useQuery({ queryKey: ['floor'], queryFn: () => get<FloorTable[]>('/api/floor'), refetchInterval: 20_000 })

/** Today's waiter calls; open ones (no arrivedAt) light up the floor map. */
export const useCalls = () => useQuery({ queryKey: ['calls'], queryFn: () => get<TableCall[]>('/api/table-calls/today'), refetchInterval: 15_000 })

export const useAreas = () => useQuery({ queryKey: ['areas'], queryFn: () => get<Area[]>('/api/areas'), staleTime: 5 * 60_000 })

export const useOpenOrders = () => useQuery({ queryKey: ['orders', 'open'], queryFn: () => get<Order[]>('/api/orders'), refetchInterval: 20_000 })

export const useOrder = (id?: string) =>
  useQuery({ queryKey: ['order', id], queryFn: () => get<Order>(`/api/orders/${id}`), enabled: !!id })
