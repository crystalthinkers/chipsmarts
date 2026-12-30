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

/** The two pockets on each side of a number on the wheel. */
export function neighbours(pocket: string, wheel: string[]): string[] {
  const at = wheel.indexOf(pocket)
  return at < 0 ? [] : [-2, -1, 1, 2].map(d => wheel[(at + d + wheel.length) % wheel.length])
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
