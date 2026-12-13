import { useAuth } from './auth'
import type { Tokens } from './types'

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) {
    super(message)
  }
}

let refreshing: Promise<boolean> | null = null

/** One refresh at a time; concurrent 401s wait for the same attempt. */
export function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      const rt = useAuth.getState().refreshToken
      if (!rt) return false
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: rt }),
        })
        if (!res.ok) {
          if (res.status === 401) useAuth.getState().clear()
          return false
        }
        useAuth.getState().setTokens((await res.json()) as Tokens)
        return true
      } catch {
        return false // offline: keep the session, try later
      } finally {
        setTimeout(() => (refreshing = null), 0)
      }
    })()
  }
  return refreshing
}

type Opts = { headers?: Record<string, string>; raw?: BodyInit }

export async function api<T = unknown>(method: string, path: string, body?: unknown, opts: Opts = {}, retried = false): Promise<T> {
  const { accessToken, outletId } = useAuth.getState()
  const headers: Record<string, string> = { ...opts.headers }
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  if (outletId) headers['X-Outlet-Id'] = outletId
  if (body !== undefined && !opts.raw) headers['Content-Type'] = 'application/json'
  let res: Response
  try {
    res = await fetch(path, { method, headers, body: opts.raw ?? (body === undefined ? undefined : JSON.stringify(body)) })
  } catch {
    throw new ApiError(0, 'NETWORK', 'No connection to the server. Check the internet and try again.')
  }
  if (res.status === 401 && !retried && path !== '/api/auth/login') {
    if (await refreshSession()) return api<T>(method, path, body, opts, true)
    useAuth.getState().clear()
  }
  const text = await res.text()
  const data = text ? JSON.parse(text) : undefined
  if (!res.ok) {
    throw new ApiError(res.status, data?.code ?? 'ERROR', data?.message ?? (res.status === 403 ? "You don't have permission to do this" : 'Something went wrong'), data?.fields)
  }
  return data as T
}

export const get = <T,>(path: string) => api<T>('GET', path)
export const post = <T,>(path: string, body?: unknown, headers?: Record<string, string>) => api<T>('POST', path, body ?? {}, { headers })
export const put = <T,>(path: string, body: unknown) => api<T>('PUT', path, body)
export const patch = <T,>(path: string, body: unknown) => api<T>('PATCH', path, body)
export const del = <T,>(path: string) => api<T>('DELETE', path)

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
