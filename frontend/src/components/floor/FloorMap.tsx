import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { money } from '@/lib/format'
import { chime } from '@/lib/chime'
import { useCurrentOutlet } from '@/lib/queries'
import type { Area, CallReason, FloorTable, Outlet, TableCall, WaitKind } from '@/lib/types'
import { cn } from '@/lib/utils'


export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const i = window.setInterval(() => setNow(Date.now()), ms); return () => window.clearInterval(i) }, [ms])
  return now
}

/** Seconds a table may wait before it shows as late: CALL = a guest's waiter call, the rest = what a seated table waits on. */
export type Limits = Record<'CALL' | WaitKind, number>
export const limitsFor = (o?: Outlet): Limits => ({
  CALL: (o?.waitCallMin ?? 2) * 60, ORDER: (o?.waitOrderMin ?? 2) * 60, FOOD: (o?.waitFoodMin ?? 20) * 60,
  SERVE: (o?.waitServeMin ?? 2) * 60, BILL: (o?.waitBillMin ?? 5) * 60,
})
/** The current outlet's targets, set in Settings. */
export const useLimits = () => limitsFor(useCurrentOutlet())
export const waitLabel = (k: WaitKind) => ({ ORDER: 'Waiting to order', FOOD: 'Waiting for food', SERVE: 'Food ready, not served', BILL: 'Waiting for the bill' })[k]
const waitTag = (k: WaitKind) => ({ ORDER: 'ORDER', FOOD: 'FOOD', SERVE: 'SERVE', BILL: 'BILL' })[k]

/** What a seated table is waiting on, for how long, and whether that's over the limit. */
export function tableWait(t: FloorTable, now: number, limits: Limits) {
  if (!t.waitingFor || !t.waitingSince) return null
  const seconds = Math.max(0, (now - new Date(t.waitingSince).getTime()) / 1000)
  const limit = limits[t.waitingFor]
  return { kind: t.waitingFor, seconds, limit, late: seconds > limit }
}

const mins = (s: number) => (s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`)

export const clock = (s: number) => `${Math.floor(Math.abs(s) / 60)}:${String(Math.floor(Math.abs(s) % 60)).padStart(2, '0')}`
export const reasonLabel = (r: CallReason) => ({ ORDER: 'Wants to order', HELP: 'Needs help', BILL: 'Wants the bill' })[r]
export const waitedS = (c: TableCall, now: number) => Math.max(0, (now - new Date(c.createdAt).getTime()) / 1000)

/** Chimes when a new waiter call appears (not for the ones already open when the screen loads). */
export function useCallChime(calls: TableCall[] | undefined, enabled = true) {
  const seen = useRef<Set<string>>(undefined)
  useEffect(() => {
    if (!calls) return
    const open = calls.filter((c) => !c.arrivedAt)
    if (seen.current && enabled && open.some((c) => !seen.current!.has(c.id))) chime()
    seen.current = new Set(open.map((c) => c.id))
  }, [calls, enabled])
}

const INK = '#1B1915', PAPER = '#F6F1E7', ACCENT = '#E2A11B', DANGER = '#B3261E', OK = '#3D6E35', INFO = '#2F5175', LINE = '#C4B9A4'
const fillBox: CSSProperties = { transformBox: 'fill-box', transformOrigin: 'center' }

interface MapProps {
  tables: FloorTable[]
  areas: Area[]
  calls: TableCall[]
  now: number
  onTap: (t: FloorTable, call?: TableCall) => void
  limits: Limits
  /** tableId -> time a waiter arrived, for the short "reached" burst */
  arrived?: Record<string, number>
  selected?: string
  className?: string
}

/** Live top-down floor: every table with its chairs, seated guests, and any guest waiting for a waiter. */
export function FloorMap({ tables, areas, calls, now, onTap, limits, arrived = {}, selected, className }: MapProps) {
  const open = new Map(calls.filter((c) => !c.arrivedAt).map((c) => [c.tableId, c]))
  const rooms = [...areas].sort((a, b) => a.sortOrder - b.sortOrder).map((a) => ({ id: a.id, name: a.name, tables: tables.filter((t) => t.areaId === a.id) }))
  const loose = tables.filter((t) => !t.areaId || !areas.some((a) => a.id === t.areaId))
  if (loose.length) rooms.push({ id: '_', name: areas.length ? 'Other' : 'Dining hall', tables: loose })
  let n = 0
  return (
    <div className={cn('space-y-4', className)}>
      {rooms.filter((r) => r.tables.length).map((r) => {
        const busy = r.tables.filter((t) => t.state !== 'FREE').length
        return (
          <section key={r.id} className="overflow-hidden rounded-lg border-2 border-ink/80 bg-[#E7E0D1]">
            <header className="flex items-center justify-between border-b-2 border-ink/80 bg-ink px-3 py-1.5 text-paper">
              <span className="eyebrow">{r.name}</span>
              <span className="num text-[11px] text-paper/60">{busy}/{r.tables.length} seated</span>
            </header>
            <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 p-3 sm:justify-start"
              style={{ backgroundImage: 'linear-gradient(#0000000a 1px, transparent 1px), linear-gradient(90deg, #0000000a 1px, transparent 1px)', backgroundSize: '28px 28px' }}>
              {r.tables.map((t) => (
                <button key={t.id} onClick={() => onTap(t, open.get(t.id))} aria-label={`Table ${t.label}`}
                  className={cn('drop-in rounded-md outline-offset-0 transition-colors', selected === t.id && 'bg-ink/[0.07]')}
                  style={{ animationDelay: `${n++ * 35}ms` }}>
                  <TableGlyph t={t} call={open.get(t.id)} now={now} arrivedAt={arrived[t.id]} limits={limits} />
                </button>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export function FloorLegend({ className }: { className?: string }) {
  const item = (c: string, label: string, ring?: string) => (
    <span className="flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: c, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }} />{label}</span>
  )
  return (
    <div className={cn('flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2', className)}>
      {item('#FBF8F2', 'Free', LINE)}{item(INK, 'Seated')}{item(OK, 'Food ready')}{item(INFO, 'Bill asked')}
      {item(PAPER, 'Calling a waiter', ACCENT)}{item(PAPER, 'Kept waiting too long', DANGER)}
    </div>
  )
}

function TableGlyph({ t, call, now, arrivedAt, limits }: { t: FloorTable; call?: TableCall; now: number; arrivedAt?: number; limits: Limits }) {
  const wide = t.seats > 4
  const W = wide ? 200 : 150, H = 150, cx = W / 2, cy = 82
  const round = t.seats <= 2
  const hw = round ? 30 : wide ? (W - 84) / 2 : 38, hh = round ? 30 : 36
  const waited = call ? waitedS(call, now) : 0
  const wait = call ? null : tableWait(t, now, limits)
  const late = (!!call && waited > limits.CALL) || !!wait?.late
  const justArrived = arrivedAt && now - arrivedAt < 1800
  const guests = t.state === 'FREE' ? (call ? Math.min(2, t.seats) : 0) : Math.min(t.guests ?? Math.max(1, Math.ceil(t.seats / 2)), t.seats)
  const fill = t.state === 'FREE' ? '#FBF8F2' : t.state === 'READY_TO_SERVE' ? OK : t.state === 'BILL_REQUESTED' ? INFO : INK
  const text = t.state === 'FREE' ? INK : PAPER
  const tone = late ? DANGER : ACCENT
  const seats = Array.from({ length: t.seats }, (_, i) => {
    const a = (i / t.seats) * Math.PI * 2 - Math.PI / 2
    return { a, x: cx + Math.cos(a) * (hw + 20), y: cy + Math.sin(a) * (hh + 20), gx: cx + Math.cos(a) * (hw + 24), gy: cy + Math.sin(a) * (hh + 24) }
  })
  const arcR = Math.max(hw, hh) + 40
  const left = Math.max(0, 1 - waited / limits.CALL)
  const seatedMin = t.since ? Math.max(0, Math.floor((now - new Date(t.since).getTime()) / 60000)) : 0

  return (
    <svg viewBox={`0 0 ${W} ${H + 12}`} width={W * 0.78} height={(H + 12) * 0.78} className="block overflow-visible" aria-hidden
      style={late ? { animation: 'shake 2.2s ease-in-out infinite' } : undefined}>
      {/* calling: radiating rings + countdown arc */}
      {(call || wait?.late) && [0, 0.9].map((d) => (
        <circle key={d} cx={cx} cy={cy} r={Math.max(hw, hh) + 14} fill="none" stroke={tone} strokeWidth={3}
          style={{ ...fillBox, animation: `call-ring ${late ? 1 : 1.8}s ease-out ${d}s infinite` }} />
      ))}
      {call && (
        <>
          <circle cx={cx} cy={cy} r={arcR} fill="none" stroke={tone} strokeOpacity={0.18} strokeWidth={4} />
          <circle cx={cx} cy={cy} r={arcR} fill="none" stroke={tone} strokeWidth={4} strokeLinecap="round" pathLength={100}
            strokeDasharray={`${late ? 100 : left * 100} 100`} transform={`rotate(-90 ${cx} ${cy})`} style={{ transition: 'stroke-dasharray 1s linear' }} />
        </>
      )}
      {/* waiter reached: green burst */}
      {justArrived && <circle cx={cx} cy={cy} r={Math.max(hw, hh) + 10} fill="none" stroke={OK} strokeWidth={5} style={{ ...fillBox, animation: 'arrive-burst .9s ease-out both' }} />}

      {/* chairs */}
      {seats.map((s, i) => (
        <rect key={i} x={s.x - 10} y={s.y - 7} width={20} height={14} rx={4} fill={t.state === 'FREE' && !call ? '#EFE9DD' : '#D9CFBC'} stroke={LINE}
          transform={`rotate(${(s.a * 180) / Math.PI + 90} ${s.x} ${s.y})`} />
      ))}
      {/* table top */}
      {round
        ? <circle cx={cx} cy={cy} r={hw} fill={fill} stroke={call || late ? tone : t.state === 'FREE' ? LINE : 'none'} strokeWidth={call || late ? 3 : 1.5} />
        : <rect x={cx - hw} y={cy - hh} width={hw * 2} height={hh * 2} rx={8} fill={fill} stroke={call || late ? tone : t.state === 'FREE' ? LINE : 'none'} strokeWidth={call || late ? 3 : 1.5} />}
      {/* seated guests, seen from above */}
      {seats.slice(0, guests).map((s, i) => {
        const skin = late ? DANGER : call ? '#B7791F' : t.state === 'FREE' ? '#6B5E4B' : '#7A6D58'
        return (
          <g key={i} style={{ ...fillBox, animation: late ? undefined : `breathe ${3 + (i % 3) * 0.4}s ease-in-out ${i * 0.3}s infinite` }}>
            <ellipse cx={s.gx} cy={s.gy} rx={11} ry={7} fill={skin} opacity={0.35} transform={`rotate(${(s.a * 180) / Math.PI + 90} ${s.gx} ${s.gy})`} />
            <circle cx={s.gx} cy={s.gy} r={6.5} fill={skin} />
            {late && [0, 1].map((k) => (
              <circle key={k} cx={s.gx + (k ? 5 : -5)} cy={s.gy - 8} r={2.4} fill="#9C8F7C"
                style={{ ...fillBox, ['--hx' as string]: k ? '5px' : '-5px', animation: `huff 1.1s ease-out ${k * 0.5 + i * 0.15}s infinite` }} />
            ))}
          </g>
        )
      })}

      {/* food ready: steam off the table */}
      {t.state === 'READY_TO_SERVE' && !call && [-14, 0, 14].map((dx, i) => (
        <path key={dx} d={`M${cx + dx} ${cy - 6} q -5 -7 0 -13 t 0 -13`} fill="none" stroke={PAPER} strokeWidth={2.4} strokeLinecap="round"
          style={{ ...fillBox, animation: `steam 1.8s ease-out ${i * 0.45}s infinite` }} />
      ))}

      {/* label */}
      <text x={cx} y={t.state === 'FREE' || t.state === 'READY_TO_SERVE' ? cy + 6 : cy + 1} textAnchor="middle" fontFamily="JetBrains Mono Variable, monospace" fontWeight={800} fontSize={18} fill={text}>{t.label}</text>
      {t.state === 'FREE' && !call && <text x={cx} y={cy + 22} textAnchor="middle" fontSize={10} fill="#847B6C" fontFamily="JetBrains Mono Variable, monospace">{t.seats} seats</text>}
      {(t.state === 'OCCUPIED' || t.state === 'BILL_REQUESTED') && (
        <text x={cx} y={cy + 17} textAnchor="middle" fontSize={10} fill={PAPER} opacity={0.75} fontFamily="JetBrains Mono Variable, monospace">{money(t.total)} · {seatedMin}m</text>
      )}
      {t.state === 'BILL_REQUESTED' && !call && (
        <g style={{ animation: 'bob 1.4s ease-in-out infinite' }}>
          <rect x={cx + hw - 8} y={cy - hh - 14} width={22} height={26} rx={2} fill={PAPER} stroke={INFO} strokeWidth={2} />
          <path d={`M${cx + hw - 3} ${cy - hh - 6}h12M${cx + hw - 3} ${cy - hh}h12M${cx + hw - 3} ${cy - hh + 6}h8`} stroke={INFO} strokeWidth={2} />
        </g>
      )}

      {/* call badge above the table */}
      {call && (
        <g style={{ ...fillBox, animation: 'pop .35s ease-out both' }}>
          <rect x={cx - 44} y={0} width={88} height={20} rx={3} fill={tone} />
          <text x={cx} y={14} textAnchor="middle" fontSize={11} fontWeight={800} fill={late ? '#fff' : INK} fontFamily="JetBrains Mono Variable, monospace">
            {late ? `+${clock(waited - limits.CALL)} LATE` : `${call.reason === 'BILL' ? 'BILL' : call.reason === 'ORDER' ? 'ORDER' : 'HELP'} ${clock(limits.CALL - waited)}`}
          </text>
        </g>
      )}
      {wait && (
        <g style={{ ...fillBox, animation: 'pop .35s ease-out both' }}>
          <rect x={cx - 44} y={0} width={88} height={20} rx={3} fill={wait.late ? DANGER : PAPER} stroke={wait.late ? DANGER : INK} strokeWidth={1.5} />
          <text x={cx} y={14} textAnchor="middle" fontSize={11} fontWeight={800} fill={wait.late ? '#fff' : INK} fontFamily="JetBrains Mono Variable, monospace">
            {waitTag(wait.kind)} {mins(wait.seconds)}{wait.late ? ' LATE' : ''}
          </text>
        </g>
      )}
      {late && <AngryFace x={cx + hw + 8} y={cy - hh - 2} />}
      {justArrived && (
        <g style={{ ...fillBox, animation: 'pop .4s ease-out both' }}>
          <circle cx={cx} cy={cy - hh - 6} r={13} fill={OK} />
          <path d={`M${cx - 6} ${cy - hh - 6} l4 4 l8 -8`} fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  )
}

/** A guest who has waited too long: red face, scowl, steam out of the ears. */
function AngryFace({ x, y }: { x: number; y: number }) {
  return (
    <g style={{ ...fillBox, animation: 'pop .4s ease-out both' }}>
      {[-1, 1].map((s) => (
        <circle key={s} cx={x + s * 19} cy={y - 8} r={4.5} fill="#A89C88" style={{ ...fillBox, ['--hx' as string]: `${s * 6}px`, animation: `huff 1s ease-out ${s > 0 ? 0.45 : 0}s infinite` }} />
      ))}
      <circle cx={x} cy={y} r={18} fill={DANGER} stroke="#7A1712" strokeWidth={1.5} />
      <path d={`M${x - 11} ${y - 9} l7 4 M${x + 11} ${y - 9} l-7 4`} stroke="#fff" strokeWidth={3} strokeLinecap="round" />
      <circle cx={x - 5.5} cy={y - 1} r={2.3} fill="#fff" />
      <circle cx={x + 5.5} cy={y - 1} r={2.3} fill="#fff" />
      <path d={`M${x - 7} ${y + 10} q7 -7 14 0`} fill="none" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" />
    </g>
  )
}
