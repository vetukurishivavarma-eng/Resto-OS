import { expect, test } from 'vitest'
import { previewBill } from './bill'

test('matches the server bill for table T3 (5% GST added on top)', () => {
  const b = previewBill([{ unitPrice: 280, quantity: 2, taxRatePct: 5, inclusive: false }, { unitPrice: 410, quantity: 1, taxRatePct: 5, inclusive: false }])
  expect(b).toEqual({ subtotal: 970, serviceCharge: 0, tax: 48.5, roundOff: 0.5, total: 1019 })
})

test('menu price includes GST, service charge is taxed too', () => {
  const b = previewBill([{ unitPrice: 105, quantity: 1, taxRatePct: 5, inclusive: true }], 10, false)
  expect(b).toEqual({ subtotal: 100, serviceCharge: 10, tax: 5.5, roundOff: 0, total: 115.5 })
})
