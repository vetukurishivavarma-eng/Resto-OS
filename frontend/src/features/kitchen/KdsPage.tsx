import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, BellOff, Maximize, Undo2, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { get, post, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { elapsed, minutesSince } from '@/lib/format'
import type { Station, Ticket } from '@/lib/types'
import { cn } from '@/lib/utils'
import { StaffBar } from '@/components/Shell'
import { channelLabel, orderTypeLabel } from '@/components/status'

const STATIONS: { id: Station | 'ALL'; label: string }[] = [
  { id: 'ALL', label: 'All' }, { id: 'KITCHEN', label: 'Kitchen' }, { id: 'GRILL', label: 'Grill / Tandoor' }, { id: 'BEVERAGE', label: 'Beverage' }, { id: 'DESSERT', label: 'Dessert' },
]
const DELAY_MIN = 15 // ponytail: fixed threshold; make it per-outlet/per-dish once prep times are configured

type Action = 'accept' | 'start' | 'ready' | 'serve' | 'recall'

export function KdsPage() {
  const me = useAuth((s) => s.me)!
  const qc = useQueryClient()
  const [station, setStation] = useState<Station | 'ALL'>(() => (localStorage.getItem('ros-kds-station') as Station | null) ?? me.kitchenStation ?? 'ALL')
  const [sound, setSound] = useState(() => localStorage.getItem('ros-kds-sound') !== 'off')
  const [now, setNow] = useState(Date.now())
  const seen = useRef<Set<string> | null>(null)

  useEffect(() => { localStorage.setItem('ros-kds-station', station) }, [station])
  useEffect(() => { localStorage.setItem('ros-kds-sound', sound ? 'on' : 'off') }, [sound])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  const board = useQuery({
    queryKey: ['kitchen', station],
    queryFn: () => get<Ticket[]>(`/api/kitchen/tickets${station === 'ALL' ? '' : `?station=${station}`}`),
    refetchInterval: 15_000, // safety net; WebSocket pushes changes instantly
  })

  // chime for tickets we haven't seen before (not on first load)
  useEffect(() => {
    if (!board.data) return
    const ids = new Set(board.data.map((t) => t.id))
    if (seen.current && sound && board.data.some((t) => t.status === 'NEW' && !seen.current!.has(t.id))) chime()
    seen.current = ids
  }, [board.data, sound])

  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: Action }) => post(`/api/kitchen/tickets/${id}/${action}`),
    onMutate: async ({ id, action }) => {
      // instant feedback: move the card before the server answers
      const key = ['kitchen', station]
      const prev = qc.getQueryData<Ticket[]>(key)
      const next: Record<Action, Ticket['status']> = { accept: 'ACCEPTED', start: 'PREPARING', ready: 'READY', serve: 'SERVED', recall: 'PREPARING' }
      qc.setQueryData<Ticket[]>(key, (old) => old?.map((t) => (t.id === id ? { ...t, status: next[action], readyAt: action === 'ready' ? new Date().toISOString() : t.readyAt } : t)))
      return { prev }
    },
    onError: (e, _v, ctx) => { qc.setQueryData(['kitchen', station], ctx?.prev); toast.error(errorMessage(e)) },
    onSettled: () => qc.invalidateQueries({ queryKey: ['kitchen'] }),
  })

  const tickets = board.data ?? []
  const cols: { title: string; list: Ticket[]; tone: string }[] = [
    { title: 'New', list: tickets.filter((t) => t.status === 'NEW' || t.status === 'ACCEPTED'), tone: 'text-sky-300' },
    { title: 'Preparing', list: tickets.filter((t) => t.status === 'PREPARING'), tone: 'text-accent' },
    { title: 'Ready', list: tickets.filter((t) => t.status === 'READY'), tone: 'text-[#9DCB8F]' },
  ]
  const delayed = tickets.filter((t) => t.status !== 'READY' && t.status !== 'SERVED' && minutesSince(t.createdAt, now) >= DELAY_MIN).length

  return (
    <div className="flex h-full flex-col bg-[#12110E] text-paper">
      <StaffBar dark title={<span className="flex items-center gap-3">Kitchen{delayed > 0 && <span className="rounded-sm bg-danger px-2 py-0.5 text-xs font-semibold text-white">{delayed} delayed</span>}</span>}>
        <span className="num hidden text-lg font-semibold text-white/80 sm:block">{new Date(now).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span>
        <button onClick={() => setSound(!sound)} aria-label={sound ? 'Mute new-order sound' : 'Turn on new-order sound'} className="flex size-9 items-center justify-center rounded-lg text-white/70 hover:bg-white/10">{sound ? <Bell className="size-5" /> : <BellOff className="size-5" />}</button>
        <button onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})} aria-label="Full screen" className="hidden size-9 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 sm:flex"><Maximize className="size-5" /></button>
      </StaffBar>

      <nav className="flex shrink-0 gap-2 overflow-x-auto border-b border-white/10 px-3 py-2">
        {STATIONS.map((s) => (
          <button key={s.id} onClick={() => setStation(s.id)} className={cn('h-11 shrink-0 rounded-lg px-4 text-base font-semibold', station === s.id ? 'bg-white text-black' : 'bg-white/5 text-white/70 hover:bg-white/10')}>{s.label}</button>
        ))}
      </nav>

      {board.error && <p className="bg-danger px-4 py-2 text-center font-medium">Can't reach the server. Showing the last known orders.</p>}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 md:grid-cols-3 md:overflow-hidden">
        {cols.map((c) => (
          <section key={c.title} className="flex min-h-0 flex-col rounded-xl bg-white/[0.03]">
            <h2 className={cn('flex items-center justify-between px-3 py-2 text-sm font-bold tracking-wide uppercase', c.tone)}>
              {c.title}<span className="num rounded-full bg-white/10 px-2 text-white">{c.list.length}</span>
            </h2>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2 pb-2">
              {c.list.length === 0 && <p className="py-10 text-center text-sm text-white/30">{board.isLoading ? 'Loading…' : 'Nothing here'}</p>}
              {c.list.map((t) => <TicketCard key={t.id} t={t} now={now} busy={act.isPending && act.variables?.id === t.id} onAct={(action) => act.mutate({ id: t.id, action })} />)}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

function TicketCard({ t, now, onAct, busy }: { t: Ticket; now: number; onAct: (a: Action) => void; busy: boolean }) {
  const age = minutesSince(t.createdAt, now)
  const late = t.status !== 'READY' && age >= DELAY_MIN
  const where = t.channel !== 'DIRECT' ? `${channelLabel(t.channel)} ${t.platformOrderRef ?? ''} · pack` : t.orderType === 'DINE_IN' ? `Table ${t.tableLabel}` : `${orderTypeLabel(t.orderType)}${t.customerName ? ` · ${t.customerName}` : ''}`
  return (
    <article className={cn('overflow-hidden rounded-md bg-paper text-ink shadow-lg', late && 'ring-4 ring-danger', t.priority && !late && 'ring-4 ring-accent')}>
      <header className={cn('flex items-center justify-between px-3 py-2', late ? 'bg-danger text-white' : t.status === 'READY' ? 'bg-ok text-white' : 'bg-ink text-paper')}>
        <div className="min-w-0">
          <p className="truncate text-lg font-bold leading-tight">{where}</p>
          <p className="text-xs opacity-80">KOT {t.kotNo} · Order #{t.orderNo} · {t.station.toLowerCase()}</p>
        </div>
        <div className="text-right">
          {t.priority && <span className="mb-0.5 flex items-center justify-end gap-1 text-xs font-bold text-accent"><Zap className="size-3.5" />RUSH</span>}
          <span className="num text-xl font-bold">{elapsed(t.createdAt, t.status === 'READY' && t.readyAt ? new Date(t.readyAt).getTime() : now)}</span>
        </div>
      </header>
      <ul className="space-y-1.5 px-3 py-3">
        {t.items.map((i, n) => (
          <li key={n} className={cn(i.cancelled && 'text-black/30 line-through')}>
            <p className="text-[17px] leading-snug font-semibold"><span className="num mr-2 inline-block min-w-7 rounded bg-black/10 px-1 text-center">{i.quantity}</span>{i.name}</p>
            {i.notes && !i.cancelled && <p className="mt-0.5 ml-9 rounded bg-yellow-300 px-1.5 py-0.5 text-sm font-semibold text-black">{i.notes}</p>}
            {i.cancelled && <p className="ml-9 text-xs font-bold text-danger no-underline">CANCELLED</p>}
          </li>
        ))}
        {t.orderNotes && <li className="rounded bg-yellow-300 px-2 py-1 text-sm font-semibold">Order note: {t.orderNotes}</li>}
      </ul>
      <footer className="flex gap-2 px-3 pb-3">
        {t.status === 'NEW' && <>
          <KBtn tone="dark" onClick={() => onAct('accept')} disabled={busy}>Accept</KBtn>
          <KBtn tone="amber" onClick={() => onAct('start')} disabled={busy}>Start cooking</KBtn>
        </>}
        {t.status === 'ACCEPTED' && <KBtn tone="amber" onClick={() => onAct('start')} disabled={busy}>Start cooking</KBtn>}
        {t.status === 'PREPARING' && <KBtn tone="green" onClick={() => onAct('ready')} disabled={busy}>Mark ready</KBtn>}
        {t.status === 'READY' && <>
          <button onClick={() => onAct('recall')} disabled={busy} aria-label="Undo ready" className="flex h-14 w-14 items-center justify-center rounded-lg border-2 border-black/15 text-black/60"><Undo2 className="size-5" /></button>
          <KBtn tone="dark" onClick={() => onAct('serve')} disabled={busy}>Picked up</KBtn>
        </>}
      </footer>
    </article>
  )
}

function KBtn({ tone, children, ...p }: { tone: 'dark' | 'amber' | 'green' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...p} className={cn('h-14 flex-1 rounded-md text-lg font-bold transition-transform active:scale-[0.97] disabled:opacity-60',
      tone === 'dark' ? 'bg-ink text-paper' : tone === 'amber' ? 'bg-accent text-ink' : 'bg-ok text-white')}>{children}</button>
  )
}

let audio: AudioContext | undefined
function chime() {
  try {
    audio ??= new AudioContext()
    const t = audio.currentTime
    ;[880, 1320].forEach((f, i) => {
      const o = audio!.createOscillator(), g = audio!.createGain()
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t + i * 0.18)
      g.gain.exponentialRampToValueAtTime(0.3, t + i * 0.18 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.35)
      o.connect(g).connect(audio!.destination)
      o.start(t + i * 0.18)
      o.stop(t + i * 0.18 + 0.4)
    })
  } catch { /* audio blocked until first tap */ }
}
