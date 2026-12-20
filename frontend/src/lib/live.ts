import { useEffect } from 'react'
import { create } from 'zustand'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from './auth'
import { refreshSession } from './api'

type LiveStatus = 'connecting' | 'live' | 'offline'
export const useLiveStatus = create<{ status: LiveStatus; online: boolean; lastEvent: number }>(() => ({
  status: 'connecting',
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  lastEvent: 0,
}))

const TOPIC_KEYS: Record<string, string[][]> = {
  orders: [['orders'], ['order'], ['floor'], ['overview'], ['day']],
  tables: [['floor']],
  calls: [['calls'], ['floor'], ['orders']],
  bookings: [['bookings']],
  feedback: [['feedback']],
  kitchen: [['kitchen'], ['order']],
  menu: [['menu']],
}

/**
 * Keeps a WebSocket open for the current outlet and turns server "something changed" events into
 * query invalidations. Reconnects with backoff; screens also poll slowly, so a dropped socket only
 * delays updates, it never loses them.
 */
export function useLiveUpdates() {
  const qc = useQueryClient()
  const token = useAuth((s) => s.accessToken)
  const outletId = useAuth((s) => s.outletId)

  useEffect(() => {
    const onOnline = () => useLiveStatus.setState({ online: true })
    const onOffline = () => useLiveStatus.setState({ online: false, status: 'offline' })
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  useEffect(() => {
    if (!token || !outletId) return
    let ws: WebSocket | null = null
    let stopped = false
    let attempt = 0
    let ping: number | undefined
    let retry: number | undefined

    const connect = () => {
      if (stopped) return
      useLiveStatus.setState({ status: 'connecting' })
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      const t = useAuth.getState().accessToken
      ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(t ?? '')}&outlet=${outletId}`)
      ws.onopen = () => {
        attempt = 0
        useLiveStatus.setState({ status: 'live' })
        qc.invalidateQueries() // catch up on anything missed while disconnected
        ping = window.setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('ping'), 25_000)
      }
      ws.onmessage = (m) => {
        if (m.data === 'pong') return
        try {
          const { topic } = JSON.parse(m.data) as { topic: string }
          ;(TOPIC_KEYS[topic] ?? []).forEach((queryKey) => qc.invalidateQueries({ queryKey }))
          useLiveStatus.setState({ lastEvent: Date.now() })
        } catch { /* ignore malformed */ }
      }
      ws.onclose = async () => {
        window.clearInterval(ping)
        if (stopped) return
        useLiveStatus.setState({ status: 'offline' })
        attempt++
        if (attempt === 2) await refreshSession() // handshake may have failed on an expired token
        retry = window.setTimeout(connect, Math.min(15_000, 1000 * 2 ** Math.min(attempt, 4)))
      }
    }
    connect()
    return () => {
      stopped = true
      window.clearInterval(ping)
      window.clearTimeout(retry)
      ws?.close()
    }
  }, [token, outletId, qc])
}
