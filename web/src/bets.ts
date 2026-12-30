export type Chip = { id: string; amount: number }

const PAIRS: Record<string, string> = { red: 'black', black: 'red', odd: 'even', even: 'odd', low: 'high', high: 'low' }

/** Moves outside bets to their opposites. Red goes to black, and money on one dozen goes to the two you left open.
 *  Numbers, splits and corners have no opposite, so they stay. The total bet never changes. */
export function flip(placed: Map<string, number>): Chip[] {
  const next: Chip[] = []
  for (const [id, amount] of placed) if (!/^(dozen|col)\d$/.test(id)) next.push({ id: PAIRS[id] ?? id, amount })
  for (const kind of ['dozen', 'col']) {
    const ids = [1, 2, 3].map(i => kind + i), on = ids.filter(id => placed.has(id)), off = ids.filter(id => !placed.has(id))
    if (!off.length) on.forEach(id => next.push({ id, amount: placed.get(id)! }))
    else if (on.length) {
      const total = on.reduce((a, id) => a + placed.get(id)!, 0), each = Math.floor(total / off.length)
      off.forEach((id, i) => { const amount = each + (i < total % off.length ? 1 : 0); if (amount) next.push({ id, amount }) })
    }
  }
  return next
}

/** How one tap on a number spreads: that many neighbours a side, or everything between two numbers. */
export type Spread = 0 | 1 | 2 | 3 | 4 | 5 | 'wheel' | 'count'

/** A number and the pockets beside it on the wheel, in wheel order. */
export const neighbours = (pocket: string, wheel: string[], each: number): string[] => {
  const at = wheel.indexOf(pocket)
  return Array.from({ length: each * 2 + 1 }, (_, i) => wheel[(at + i - each + wheel.length) % wheel.length])
}

/** Every pocket from one number to another, both included: the short way round the wheel, or in counting order. */
export function between(a: string, b: string, wheel: string[], how: 'wheel' | 'count'): string[] {
  const value = (p: string) => (p === '00' ? -1 : Number(p))
  const list = how === 'wheel' ? wheel : [...wheel].sort((x, y) => value(x) - value(y))
  let i = list.indexOf(a), j = list.indexOf(b)
  if (how === 'count') return list.slice(Math.min(i, j), Math.max(i, j) + 1)
  const n = list.length
  if ((j - i + n) % n > n / 2) [i, j] = [j, i]
  return Array.from({ length: ((j - i + n) % n) + 1 }, (_, k) => list[(i + k) % n])
}

const KEY = 'chipsmarts-bets'
export const MOST_SAVED = 6
export function loadBets(): Chip[][] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    const ok = (c: Chip) => typeof c?.id === 'string' && Number.isInteger(c.amount) && c.amount > 0
    return Array.isArray(kept) ? kept.filter(b => Array.isArray(b) && b.length && b.every(ok)).slice(0, MOST_SAVED) : []
  } catch { return [] }
}
export function saveBets(bets: Chip[][]) {
  try { localStorage.setItem(KEY, JSON.stringify(bets)) } catch { /* storage is optional */ }
}
