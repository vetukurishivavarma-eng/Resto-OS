import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Me, Perm, Role, Tokens } from './types'

interface AuthState {
  accessToken?: string
  refreshToken?: string
  me?: Me
  outletId?: string
  setTokens: (t: Tokens) => void
  setMe: (me: Me) => void
  setOutlet: (id: string) => void
  clear: () => void
}

export const useAuth = create<AuthState>()(
  persist(
    (set, get) => ({
      setTokens: (t) => set({ accessToken: t.accessToken, refreshToken: t.refreshToken, me: t.user, outletId: pickOutlet(t.user, get().outletId) }),
      setMe: (me) => set({ me, outletId: pickOutlet(me, get().outletId) }),
      setOutlet: (outletId) => set({ outletId }),
      clear: () => set({ accessToken: undefined, refreshToken: undefined, me: undefined }),
    }),
    { name: 'ros-auth' },
  ),
)

/** Keep the device's chosen outlet if the user still has it, else the first one. */
function pickOutlet(me: Me, current?: string) {
  return me.outlets.some((o) => o.id === current) ? current : me.outlets[0]?.id
}

export const can = (me: Me | undefined, p: Perm) => !!me?.permissions.includes(p)

export function homeFor(role: Role) {
  switch (role) {
    case 'CASHIER': return '/pos'
    case 'WAITER': return '/waiter'
    case 'KITCHEN': return '/kds'
    default: return '/app'
  }
}
