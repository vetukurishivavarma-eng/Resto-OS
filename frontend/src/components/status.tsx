import { Badge, type Tone } from '@/components/ui/misc'
import type { Channel, Order, OrderStatus, OrderType, PayMethod, TicketStatus } from '@/lib/types'

const orderTone: Record<OrderStatus, [Tone, string]> = {
  CREATED: ['neutral', 'Not sent'],
  CONFIRMED: ['blue', 'In kitchen'],
  PREPARING: ['amber', 'Preparing'],
  READY: ['green', 'Ready'],
  COMPLETED: ['neutral', 'Completed'],
  CANCELLED: ['red', 'Cancelled'],
}
export const OrderStatusBadge = ({ status }: { status: OrderStatus }) => <Badge tone={orderTone[status][0]} dot>{orderTone[status][1]}</Badge>

const ticketTone: Record<TicketStatus, [Tone, string]> = {
  NEW: ['blue', 'Sent'],
  ACCEPTED: ['blue', 'Accepted'],
  PREPARING: ['amber', 'Cooking'],
  READY: ['green', 'Ready'],
  SERVED: ['neutral', 'Served'],
  CANCELLED: ['red', 'Cancelled'],
}
export const KitchenBadge = ({ status }: { status?: TicketStatus }) =>
  status ? <Badge tone={ticketTone[status][0]}>{ticketTone[status][1]}</Badge> : <Badge>Not sent</Badge>

export function PaymentBadge({ order }: { order: Pick<Order, 'paymentStatus' | 'status'> }) {
  if (order.status === 'CANCELLED') return null
  const m = { UNPAID: ['neutral', 'Unpaid'], PARTIAL: ['amber', 'Part paid'], PAID: ['green', 'Paid'], REFUNDED: ['red', 'Refunded'] } as const
  const [tone, label] = m[order.paymentStatus]
  return <Badge tone={tone}>{label}</Badge>
}

export const orderTypeLabel = (t: OrderType) => ({ DINE_IN: 'Dine-in', TAKEAWAY: 'Takeaway', DELIVERY: 'Delivery' })[t]

export const channelLabel = (c: Channel) => ({ DIRECT: 'Direct', SWIGGY: 'Swiggy', ZOMATO: 'Zomato' })[c]
export const methodLabel = (m: PayMethod) => ({ CASH: 'Cash', CARD: 'Card', UPI: 'UPI', PLATFORM: 'Paid on app' })[m]

export const orderWhere = (o: Pick<Order, 'orderType' | 'tableLabel'> & Partial<Pick<Order, 'channel' | 'platformOrderRef'>>) =>
  o.channel && o.channel !== 'DIRECT' ? `${channelLabel(o.channel)} ${o.platformOrderRef ?? ''}`.trim()
    : o.orderType === 'DINE_IN' ? `Table ${o.tableLabel ?? ''}` : orderTypeLabel(o.orderType)
