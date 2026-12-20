// Mirrors the backend response records. Money arrives as JSON numbers (BigDecimal, 2 dp).

export type Role = 'OWNER' | 'MANAGER' | 'CASHIER' | 'WAITER' | 'KITCHEN'
export type Perm =
  | 'ORDER_TAKE' | 'ORDER_ITEM_REMOVE' | 'TABLE_TRANSFER' | 'ORDER_CANCEL' | 'ORDER_VIEW_ALL' | 'KITCHEN_OPERATE'
  | 'BILL_SETTLE' | 'DISCOUNT_APPLY' | 'BILL_EDIT' | 'REFUND' | 'REPORTS_VIEW' | 'MENU_MANAGE' | 'STAFF_MANAGE' | 'SETUP_MANAGE'
export type Station = 'KITCHEN' | 'GRILL' | 'BEVERAGE' | 'DESSERT'
export type FoodType = 'VEG' | 'NON_VEG' | 'EGG'
export type OrderType = 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY'
export type OrderStatus = 'CREATED' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED'
export type TicketStatus = 'NEW' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED'
export type PayMethod = 'CASH' | 'CARD' | 'UPI' | 'PLATFORM'
export type Channel = 'DIRECT' | 'SWIGGY' | 'ZOMATO'
export interface ChannelTotal { channel: Channel; orders: number; sales: number; commission: number; net: number }

export interface Me {
  id: string
  name: string
  username: string
  role: Role
  permissions: Perm[]
  kitchenStation?: Station
  restaurant: { name: string; restaurantType: string; currency: string; onboardingComplete: boolean; trialEndsAt?: string }
  outlets: { id: string; name: string }[]
}

export interface Tokens { accessToken: string; refreshToken: string; expiresIn: number; user: Me }

export interface Option { id: string; name: string; price: number }
export interface MenuItem {
  id: string
  categoryId: string
  name: string
  shortCode?: string
  description?: string
  price: number
  foodType: FoodType
  station: Station
  taxConfigId?: string
  taxRatePct: number
  taxInclusive: boolean
  imageUrl?: string
  available: boolean
  sortOrder: number
  variants: Option[]
  addOns: Option[]
  prepMinutes: number
  /** Portions left; undefined = not counted. */
  stockLeft?: number | null
  lowStockAt: number
}
export interface Category { id: string; name: string; sortOrder: number }
export interface Menu { categories: Category[]; items: MenuItem[] }

export interface OrderItem {
  id: string
  menuItemId: string
  name: string
  variantName?: string
  addonsLabel?: string
  unitPrice: number
  quantity: number
  lineTotal: number
  notes?: string
  station: Station
  sentToKitchen: boolean
  cancelled: boolean
  kitchenStatus?: TicketStatus
}
export interface TicketSummary { id: string; kotNo: number; station: Station; status: TicketStatus; createdAt: string }
export interface PaymentView { id: string; method: PayMethod; amount: number; tendered?: number; changeGiven?: number; reference?: string; createdAt: string }
export interface RefundView { id: string; method: PayMethod; amount: number; reason: string; createdAt: string }
export interface HistoryView { fromStatus?: OrderStatus; toStatus: OrderStatus; by?: string; note?: string; at: string }

export interface Order {
  id: string
  orderNo: number
  orderType: OrderType
  channel: Channel
  source: OrderSource
  platformOrderRef?: string
  commissionPct: number
  tableId?: string
  tableLabel?: string
  status: OrderStatus
  customerName?: string
  customerPhone?: string
  deliveryAddress?: string
  guests?: number
  notes?: string
  billRequested: boolean
  discountType?: 'PERCENT' | 'FLAT'
  discountValue: number
  discountReason?: string
  subtotal: number
  discountAmount: number
  serviceCharge: number
  taxTotal: number
  roundOff: number
  total: number
  paidTotal: number
  refundedTotal: number
  balance: number
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID' | 'REFUNDED'
  invoiceNo?: string
  createdAt: string
  completedAt?: string
  createdByName?: string
  items: OrderItem[]
  tickets: TicketSummary[]
  payments?: PaymentView[]
  refunds?: RefundView[]
  history?: HistoryView[]
}

export interface Receipt {
  restaurantName: string
  legalName?: string
  fssaiNo?: string
  currency: string
  outletName: string
  address?: string
  phone?: string
  header?: string
  footer?: string
  invoice?: { invoiceNo: string; issuedAt: string; cgst: number; sgst: number; otherTax: number; gstin?: string; printCount: number }
  order: Order
}

export type TableState = 'FREE' | 'OCCUPIED' | 'READY_TO_SERVE' | 'BILL_REQUESTED'
export interface FloorTable {
  id: string
  label: string
  seats: number
  areaId?: string
  state: TableState
  orderId?: string
  orderNo?: number
  orderStatus?: OrderStatus
  total?: number
  guests?: number
  since?: string
  readyTickets: number
  waitingFor?: WaitKind
  waitingSince?: string
  waiterId?: string
  waiterName?: string
  source?: OrderSource
}
export type OrderSource = 'STAFF' | 'TABLE_QR' | 'ONLINE'
export type WaitKind = 'ORDER' | 'FOOD' | 'SERVE' | 'BILL'
export interface Area { id: string; name: string; sortOrder: number }
export interface DiningTable { id: string; label: string; seats: number; areaId?: string; sortOrder: number; publicToken: string; waiterId?: string }

export type CallReason = 'ORDER' | 'HELP' | 'BILL'
export interface TableCall {
  id: string
  tableId: string
  tableLabel?: string
  reason: CallReason
  createdAt: string
  arrivedAt?: string
  arrivedBy?: string
  responseSeconds?: number
}
export interface GuestLine { name: string; quantity: number; lineTotal: number; sent: boolean }
export interface GuestTable {
  restaurant: string; outlet: string; table: string; seats: number; menu: Menu; call?: TableCall; callLimitSeconds: number
  order?: { orderNo: number; items: GuestLine[]; total: number; balance: number; waitingToConfirm: boolean }
  upiId?: string
  feedbackOrderId?: string
}
export interface Shop { restaurant: string; outlet: string; address?: string; phone?: string; open: boolean; closedReason?: string; upiId?: string; menu: Menu }
export interface Tracking { id: string; orderNo: number; status: string; type: OrderType; total: number; upiId?: string; restaurant: string }
export interface WaiterStat { userId: string; name: string; calls: number; onTime: number; avgSeconds: number }
export interface Customer { id: string; phone: string; name?: string; birthday?: string; visits: number; totalSpent: number; points: number; firstVisit: string; lastVisit: string }
export interface FeedbackView { id: string; rating: number; comment?: string; createdAt: string; orderNo: number; tableLabel?: string; customerName?: string; customerPhone?: string }
export interface FeedbackSummary { average: number; count: number; happy: number; unhappy: number; recent: FeedbackView[] }
export type ReservationStatus = 'WAITING' | 'NOTIFIED' | 'SEATED' | 'CANCELLED' | 'NO_SHOW'
export interface Reservation { id: string; kind: 'BOOKING' | 'WAITLIST'; name: string; phone?: string; partySize: number; at?: string; tableId?: string; status: ReservationStatus; notes?: string; createdAt: string; updatedAt: string }
export interface KitchenSpeed { dishes: { name: string; tickets: number; avgMinutes: number; targetMinutes: number; late: number }[]; hours: { hour: number; tickets: number; avgMinutes: number; late: number }[] }

export interface Ticket {
  id: string
  kotNo: number
  station: Station
  status: TicketStatus
  priority: boolean
  createdAt: string
  acceptedAt?: string
  startedAt?: string
  readyAt?: string
  orderId: string
  orderNo: number
  orderType: OrderType
  channel: Channel
  platformOrderRef?: string
  targetMinutes: number
  tableLabel?: string
  orderNotes?: string
  customerName?: string
  items: { name: string; quantity: number; notes?: string; cancelled: boolean }[]
}

export interface Outlet {
  id: string
  name: string
  address?: string
  city?: string
  stateCode?: string
  phone?: string
  gstin?: string
  opensAt?: string
  closesAt?: string
  serviceChargePct: number
  swiggyCommissionPct: number
  zomatoCommissionPct: number
  waitCallMin: number
  waitOrderMin: number
  waitFoodMin: number
  waitServeMin: number
  waitBillMin: number
  upiId?: string
  onlineOrdering: boolean
  publicToken: string
  roundOff: boolean
  invoicePrefix: string
  receiptHeader?: string
  receiptFooter?: string
  active: boolean
}
export interface Restaurant {
  id: string
  name: string
  restaurantType: string
  legalName?: string
  gstin?: string
  fssaiNo?: string
  currency: string
  phone?: string
  email?: string
  googleReviewUrl?: string
  onboardingComplete: boolean
}
export interface Tax { id: string; name: string; ratePct: number; inclusive: boolean; splitCgstSgst: boolean; isDefault: boolean; active: boolean }

export interface Staff {
  id: string
  name: string
  username: string
  phone?: string
  role: Role
  extraPermissions: Perm[]
  permissions: Perm[]
  kitchenStation?: Station
  active: boolean
  outletIds: string[]
  lastLoginAt?: string
}

export interface MethodTotal { method: PayMethod; count: number; amount: number }
export interface ItemTotal { name: string; quantity: number; revenue: number }
export interface Overview {
  todaySales: number
  todayOrders: number
  averageOrderValue: number
  yesterdaySales: number
  runningOrders: number
  discountsToday: number
  trend: { day: string; orders: number; sales: number }[]
  topItems: ItemTotal[]
  paymentMix: MethodTotal[]
  outlets: { outletId: string; name: string; orders: number; sales: number }[]
  channels: ChannelTotal[]
}
export interface DayClose {
  date: string
  outletName: string
  completedOrders: number
  cancelledOrders: number
  cancelledValue: number
  grossSales: number
  discounts: number
  serviceCharge: number
  cgst: number
  sgst: number
  otherTax: number
  roundOff: number
  netSales: number
  averageOrderValue: number
  payments: MethodTotal[]
  refunds: MethodTotal[]
  collected: number
  refunded: number
  netCollection: number
  openOrders: number
  openOrdersValue: number
  topItems: ItemTotal[]
  channels: ChannelTotal[]
}
export interface AuditEntry { id: string; userName?: string; action: string; entity: string; details?: string; createdAt: string }
