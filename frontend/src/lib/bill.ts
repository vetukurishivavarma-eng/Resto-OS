// Client-side preview of the bill. Mirrors backend BillCalculator; the server's numbers are final.
export interface PreviewLine { unitPrice: number; quantity: number; taxRatePct: number; inclusive: boolean }

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100

export function previewBill(lines: PreviewLine[], serviceChargePct = 0, roundOff = true) {
  const bases = lines.map((l) => {
    const gross = l.unitPrice * l.quantity
    return l.inclusive ? gross / (1 + l.taxRatePct / 100) : gross
  })
  const subtotal = r2(bases.reduce((a, b) => a + b, 0))
  const serviceCharge = r2((subtotal * serviceChargePct) / 100)
  const tax = r2(lines.reduce((sum, l, i) => sum + (bases[i] * (1 + serviceChargePct / 100) * l.taxRatePct) / 100, 0))
  const raw = subtotal + serviceCharge + tax
  const total = roundOff ? Math.round(raw) : r2(raw)
  return { subtotal, serviceCharge, tax, roundOff: r2(total - raw), total }
}
