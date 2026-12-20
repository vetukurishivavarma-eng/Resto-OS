import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { Printer } from 'lucide-react'
import { get } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useCurrentOutlet } from '@/lib/queries'
import type { DiningTable } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Logo } from '@/features/auth/Logo'

/** One card per table to print and stand on the table: scan to see the menu and call a waiter. */
export function TableQrPrintPage() {
  const me = useAuth((s) => s.me)
  const tables = useQuery({ queryKey: ['tables'], queryFn: () => get<DiningTable[]>('/api/tables') })
  return (
    <div className="min-h-full bg-white p-6 print:p-0">
      <div className="no-print mb-6 flex items-center justify-between">
        <div><p className="text-xl font-bold">Table QR cards</p><p className="text-sm text-ink-3">Print, cut and place one on each table. Each code works only for its own table.</p></div>
        <Button variant="primary" onClick={() => window.print()}><Printer />Print</Button>
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 print:grid-cols-3 print:gap-2">
        {tables.data?.map((t) => <QrCard key={t.id} t={t} restaurant={me?.restaurant.name ?? ''} />)}
      </div>
    </div>
  )
}

function QrCard({ t, restaurant }: { t: DiningTable; restaurant: string }) {
  const callMin = useCurrentOutlet()?.waitCallMin ?? 2
  const url = `${location.origin}/t/${t.publicToken}`
  const [src, setSrc] = useState<string>()
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#1B1915', light: '#FFFFFF' } }).then(setSrc) }, [url])
  return (
    <div className="flex break-inside-avoid flex-col items-center border-2 border-ink p-4 text-center">
      <Logo className="scale-90" />
      <p className="mt-2 text-xs text-ink-3">{restaurant}</p>
      <p className="num my-2 bg-ink px-3 py-1 text-2xl font-extrabold text-paper">TABLE {t.label}</p>
      {src && <img src={src} alt={`QR for table ${t.label}`} className="size-40" />}
      <p className="mt-2 text-sm font-semibold">Scan for the menu &amp; to call a waiter</p>
      <p className="mt-1 text-[10px] text-ink-3">A waiter will reach you within {callMin} minute{callMin === 1 ? '' : 's'}</p>
      <a href={url} target="_blank" rel="noreferrer" className="no-print mt-2 text-xs font-semibold underline decoration-accent decoration-2 underline-offset-4">Open guest view</a>
    </div>
  )
}
