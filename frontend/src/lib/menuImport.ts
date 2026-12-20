import type { FoodType } from './types'

export interface ImportedDish { name: string; category: string; price: string; foodType: FoodType; station: 'KITCHEN' }

const PRICE = /(?:₹|rs\.?|inr)?\s*(\d{1,5}(?:\.\d{1,2})?)\s*(?:\/-)?\s*$/i
const NON_VEG = /\b(chicken|mutton|lamb|fish|prawns?|shrimp|crab|keema|kheema|meat|beef|pork|apollo|tangdi|seekh)\b/i
const EGG = /\b(egg|omelette|omelet|anda)\b/i

/**
 * Turns a menu pasted as text (from a PDF, a Word file, or WhatsApp) into categories and dishes.
 * A line with a price at the end is a dish; a line without one starts a new category.
 * ponytail: "Half 220 / Full 380" keeps the last price; sizes are added later on the Menu page.
 */
export function parseMenu(text: string, fallbackCategory = 'Menu') {
  const categories: string[] = []
  const items: ImportedDish[] = []
  let current = ''
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (line.length < 2) continue
    const m = line.match(PRICE)
    const name = m ? line.slice(0, m.index).replace(/[\s.\-–—:·|…_]+$/, '').replace(/[.\-–—:·|…_]{2,}/g, ' ').trim() : ''
    if (!m || !name || /^\d+$/.test(name)) {
      current = line.replace(/[:\-–—]+$/, '').trim().slice(0, 80)
      if (current && !categories.includes(current)) categories.push(current)
      continue
    }
    if (!current) { current = fallbackCategory; if (!categories.includes(current)) categories.push(current) }
    items.push({ name: name.slice(0, 120), category: current, price: m[1], foodType: NON_VEG.test(name) ? 'NON_VEG' : EGG.test(name) ? 'EGG' : 'VEG', station: 'KITCHEN' })
  }
  return { categories: categories.filter((c) => items.some((i) => i.category === c)), items }
}
