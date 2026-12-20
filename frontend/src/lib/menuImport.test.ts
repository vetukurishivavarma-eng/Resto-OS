import { describe, expect, it } from 'vitest'
import { parseMenu } from './menuImport'

describe('parseMenu', () => {
  it('reads categories, dishes, prices and veg/non-veg from pasted text', () => {
    const r = parseMenu(`STARTERS
Paneer Tikka ........ ₹280
Chicken 65 - Rs. 320/-

Biryani:
Veg Dum Biryani 240
Egg Biryani   260
Mutton Biryani Half 280 / Full 480
Table 4`)
    expect(r.categories).toEqual(['STARTERS', 'Biryani'])
    expect(r.items.map((i) => [i.name, i.category, i.price, i.foodType])).toEqual([
      ['Paneer Tikka', 'STARTERS', '280', 'VEG'],
      ['Chicken 65', 'STARTERS', '320', 'NON_VEG'],
      ['Veg Dum Biryani', 'Biryani', '240', 'VEG'],
      ['Egg Biryani', 'Biryani', '260', 'EGG'],
      ['Mutton Biryani Half 280 / Full', 'Biryani', '480', 'NON_VEG'],
      ['Table', 'Biryani', '4', 'VEG'],
    ])
  })
  it('puts dishes before any heading under a fallback category', () => {
    expect(parseMenu('Masala Chai 30').items[0].category).toBe('Menu')
  })
})
