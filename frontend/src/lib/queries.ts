import { useQuery } from '@tanstack/react-query'
import { get } from './api'
import { useAuth } from './auth'
import type { FloorTable, Menu, Order, Outlet } from './types'

export const useMenu = () => useQuery({ queryKey: ['menu'], queryFn: () => get<Menu>('/api/menu'), staleTime: 60_000 })

export function useCurrentOutlet() {
  const outletId = useAuth((s) => s.outletId)
  const q = useQuery({ queryKey: ['outlets'], queryFn: () => get<Outlet[]>('/api/outlets'), staleTime: 5 * 60_000 })
  return q.data?.find((o) => o.id === outletId)
}

export const useFloor = () => useQuery({ queryKey: ['floor'], queryFn: () => get<FloorTable[]>('/api/floor'), refetchInterval: 20_000 })

export const useOpenOrders = () => useQuery({ queryKey: ['orders', 'open'], queryFn: () => get<Order[]>('/api/orders'), refetchInterval: 20_000 })

export const useOrder = (id?: string) =>
  useQuery({ queryKey: ['order', id], queryFn: () => get<Order>(`/api/orders/${id}`), enabled: !!id })
