import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Cake, Gift, MessageCircle, Search, Star, UserRoundX } from 'lucide-react'
import { get } from '@/lib/api'
import { dateTime, money } from '@/lib/format'
import { useCurrentOutlet, whatsapp } from '@/lib/queries'
import type { Customer, FeedbackSummary } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input, Segmented } from '@/components/ui/form'
import { Badge, Card, CardHeader, EmptyState, ErrorState, Skeleton, Stat } from '@/components/ui/misc'

/** Every 5th visit is on the house: the 5th, 10th... */
export const FREE_EVERY = 5
const DAY = 86_400_000

/** Days until the next birthday (0 = today), ignoring the year. */
function daysToBirthday(b?: string) {
  if (!b) return null
  const now = new Date()
  const [, m, d] = b.split('-').map(Number)
  let next = new Date(now.getFullYear(), m - 1, d)
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (next < start) next = new Date(now.getFullYear() + 1, m - 1, d)
  return Math.round((next.getTime() - start.getTime()) / DAY)
}

type View = 'all' | 'birthdays' | 'lapsed' | 'free'

export function GuestsPage() {
  const [tab, setTab] = useState<'regulars' | 'feedback'>('regulars')
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-ink-3">Bring them back</p>
          <h1 className="text-2xl font-bold">Guests</h1>
        </div>
        <Segmented value={tab} onChange={setTab} options={[{ value: 'regulars', label: 'Regulars & loyalty' }, { value: 'feedback', label: 'Feedback' }]} />
      </div>
      {tab === 'regulars' ? <Regulars /> : <FeedbackList />}
    </div>
  )
}

function Regulars() {
  const q = useQuery({ queryKey: ['customers'], queryFn: () => get<Customer[]>('/api/customers') })
  const outlet = useCurrentOutlet()
  const [view, setView] = useState<View>('all')
  const [search, setSearch] = useState('')
  const now = Date.now()
  const all = useMemo(() => q.data ?? [], [q.data])
  const isLapsed = (c: Customer) => now - new Date(c.lastVisit).getTime() > 30 * DAY
  const isBirthday = (c: Customer) => { const d = daysToBirthday(c.birthday); return d != null && d <= 7 }
  const nextFree = (c: Customer) => (c.visits + 1) % FREE_EVERY === 0
  const shown = all.filter((c) => (view === 'birthdays' ? isBirthday(c) : view === 'lapsed' ? isLapsed(c) : view === 'free' ? nextFree(c) : true))
    .filter((c) => !search || c.phone.includes(search.replace(/\D/g, '') || '§') || c.name?.toLowerCase().includes(search.toLowerCase()))
  const place = outlet?.name ?? 'us'
  const offer = (c: Customer) => {
    const who = c.name ? `Hi ${c.name.split(' ')[0]}` : 'Hi'
    if (isBirthday(c)) return `${who}, happy birthday from ${place}! 🎂 Dessert is on us when you visit this week. Show this message.`
    if (nextFree(c)) return `${who}, your next visit to ${place} is visit #${c.visits + 1}: your meal's on us (up to ₹500). See you soon!`
    if (isLapsed(c)) return `${who}, we've missed you at ${place}! Here's 15% off your next meal this month. Show this message.`
    return `${who}, thanks for being a regular at ${place}. You have ${c.points} points (₹${c.points} off your next bill).`
  }

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Regulars" value={String(all.length)} sub="Known by phone number" />
        <Stat label="Came back" value={String(all.filter((c) => c.visits > 1).length)} sub="2 or more visits" />
        <Stat label="Birthdays this week" value={String(all.filter(isBirthday).length)} />
        <Stat label="Not seen 30+ days" value={String(all.filter(isLapsed).length)} />
      </div>
      <Card>
        <CardHeader title="Regulars" description={`Every bill with a phone number counts as a visit. 1 point per ₹100 (1 point = ₹1 off). Every ${FREE_EVERY}th visit is free.`}
          action={<div className="relative"><Search className="absolute top-2.5 left-2.5 size-4 text-ink-3" /><Input className="w-52 pl-8" placeholder="Name or phone" value={search} onChange={(e) => setSearch(e.target.value)} /></div>} />
        <div className="px-5 pb-3">
          <Segmented size="md" value={view} onChange={setView} options={[
            { value: 'all', label: 'All' }, { value: 'birthdays', label: <span className="flex items-center gap-1.5"><Cake className="size-3.5" />Birthdays</span> },
            { value: 'free', label: <span className="flex items-center gap-1.5"><Gift className="size-3.5" />Next visit free</span> },
            { value: 'lapsed', label: <span className="flex items-center gap-1.5"><UserRoundX className="size-3.5" />Lapsed</span> },
          ]} />
        </div>
        {q.isLoading ? <Skeleton className="m-5 h-40" /> : shown.length === 0 ? (
          <EmptyState className="py-12" title={all.length ? 'Nobody in this list' : 'No regulars yet'} body="Ask for the guest's phone number when billing. Visits and points add up on their own." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="eyebrow border-y border-line bg-subtle text-left text-ink-3">
                <th className="px-5 py-2">Guest</th><th className="px-3 py-2 text-right">Visits</th><th className="px-3 py-2 text-right">Spent</th>
                <th className="px-3 py-2 text-right">Points</th><th className="px-3 py-2">Last visit</th><th className="px-5 py-2" />
              </tr></thead>
              <tbody className="divide-y divide-line">
                {shown.map((c) => {
                  const bd = daysToBirthday(c.birthday)
                  return (
                    <tr key={c.id}>
                      <td className="px-5 py-2.5">
                        <p className="font-medium">{c.name ?? 'Guest'}</p>
                        <p className="num text-xs text-ink-3">{c.phone}</p>
                      </td>
                      <td className="num px-3 text-right">{c.visits}</td>
                      <td className="num px-3 text-right">{money(c.totalSpent)}</td>
                      <td className="num px-3 text-right font-semibold">{c.points}</td>
                      <td className="px-3 text-xs text-ink-2">
                        {dateTime(c.lastVisit)}
                        <span className="mt-1 flex flex-wrap gap-1">
                          {bd != null && bd <= 7 && <Badge tone="amber">{bd === 0 ? 'Birthday today' : `Birthday in ${bd}d`}</Badge>}
                          {nextFree(c) && <Badge tone="green">Next visit free</Badge>}
                          {isLapsed(c) && <Badge tone="red">Lapsed</Badge>}
                        </span>
                      </td>
                      <td className="px-5 text-right">
                        <Button size="sm" onClick={() => window.open(whatsapp(offer(c), c.phone), '_blank', 'noopener')}><MessageCircle />Send offer</Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}

function FeedbackList() {
  const [days, setDays] = useState('30')
  const q = useQuery({ queryKey: ['feedback', days], queryFn: () => get<FeedbackSummary>(`/api/feedback?days=${days}`) })
  const d = q.data
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!d) return <Skeleton className="h-64" />
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Average rating" value={d.count ? `${d.average} ★` : '–'} sub={`${d.count} ratings`} />
        <Stat label="Happy (4–5★)" value={String(d.happy)} sub="Asked to post on Google" />
        <Stat label="Unhappy (1–3★)" value={String(d.unhappy)} sub="Came only to you" />
        <div className="flex items-end justify-end"><Segmented value={days} onChange={setDays} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} /></div>
      </div>
      <Card>
        <CardHeader title="What guests said" description="Low ratings first thing in the morning: call them back and you keep the guest." />
        {d.recent.length === 0 ? <EmptyState className="py-12" title="No ratings yet" body="Guests are asked for a rating on the table QR page after they pay." /> : (
          <ul className="stagger divide-y divide-line">
            {[...d.recent].sort((a, b) => a.rating - b.rating || b.createdAt.localeCompare(a.createdAt)).map((f) => (
              <li key={f.id} className={cn('flex items-start gap-4 px-5 py-3', f.rating <= 3 && 'bg-danger-50/50')}>
                <span className="flex shrink-0 gap-0.5 pt-0.5">{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn('size-4', n <= f.rating ? (f.rating <= 3 ? 'fill-danger text-danger' : 'fill-accent text-accent') : 'text-ink/15')} />)}</span>
                <div className="min-w-0 flex-1">
                  <p className={cn('text-sm', !f.comment && 'text-ink-3 italic')}>{f.comment ?? 'No comment'}</p>
                  <p className="num mt-0.5 text-xs text-ink-3">#{f.orderNo}{f.tableLabel ? ` · Table ${f.tableLabel}` : ''}{f.customerName ? ` · ${f.customerName}` : ''} · {dateTime(f.createdAt)}</p>
                </div>
                {f.rating <= 3 && f.customerPhone && (
                  <Button size="sm" onClick={() => window.open(whatsapp(`Hi${f.customerName ? ` ${f.customerName.split(' ')[0]}` : ''}, I'm the owner. I'm sorry your visit wasn't great. I'd like to make it right; your next meal is on us. Could you tell me a bit more?`, f.customerPhone), '_blank', 'noopener')}>
                    <MessageCircle />Make it right
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
