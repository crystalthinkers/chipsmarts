import { useState, useSyncExternalStore } from 'react'
import type { Settings } from './api'

const KEY = 'chipsmarts-money'
export const LEAST = 20, MOST = 1_000_000
const PRESETS = [50, 100, 200, 500, 1000, 2000, 5000, 10000]
const valid = (n: number) => Number.isInteger(n) && n >= LEAST && n <= MOST

let money = 1000
try {
  const kept = Number(localStorage.getItem(KEY))
  if (valid(kept)) money = kept
} catch { /* storage is optional */ }
const listeners = new Set<() => void>()

/** How much the player starts with, shared by every page and remembered in this browser. */
export const getMoney = () => money
export const useMoney = () => useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, getMoney)
export function setMoney(n: number) {
  if (!valid(n)) return
  money = n
  try { localStorage.setItem(KEY, String(n)) } catch { /* storage is optional */ }
  listeners.forEach(f => f())
}

/** The nearest easy bet at or below an amount: 1, 2, 5, 10, 20, 50 and so on. */
export function round(n: number) {
  if (n < 2) return 1
  const ten = 10 ** Math.floor(Math.log10(n))
  return ten * (n / ten >= 5 ? 5 : n / ten >= 2 ? 2 : 1)
}

/** Table settings that suit a starting amount: open at about 1%, with a limit of 50 opening bets. */
export function plan(bankroll: number): Pick<Settings, 'bankroll' | 'openingBet' | 'tableLimit'> {
  const openingBet = round(bankroll / 100)
  return { bankroll, openingBet, tableLimit: openingBet * 50 }
}

/** Chips for the tray, and the small and large bets that suit the amount. */
export const tray = (bankroll: number) =>
  bankroll < 200 ? { chips: [1, 2, 5, 10], small: 1, large: 5 }
  : bankroll < 2000 ? { chips: [1, 5, 25, 100], small: 5, large: 25 }
  : bankroll < 20000 ? { chips: [1, 5, 25, 100, 500], small: 25, large: 100 }
  : { chips: [1, 25, 100, 500, 1000], small: 100, large: 500 }

export function Money({ value, set, id }: { value: number; set: (n: number) => void; id: string }) {
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const ok = valid(Number(text))
  const done = () => { if (ok) { set(Number(text)); setTyping(false) } }
  return (
    <div className="money">
      <label htmlFor={id}>Start with</label>
      {typing ? (
        <form onSubmit={e => { e.preventDefault(); done() }}>
          <span>$</span>
          <input id={id} type="number" inputMode="numeric" min={LEAST} max={MOST} step={1} autoFocus value={text} aria-invalid={text !== '' && !ok} placeholder="750"
            title={`A whole amount from $${LEAST} to $${MOST.toLocaleString('en-US')}`} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Escape' && setTyping(false)} />
          <button disabled={!ok}>Set</button>
        </form>
      ) : (
        <select id={id} value={value} onChange={e => { if (e.target.value === 'other') { setText(''); setTyping(true) } else set(Number(e.target.value)) }}>
          {[...new Set([...PRESETS, value])].sort((a, b) => a - b).map(n => <option key={n} value={n}>${n.toLocaleString('en-US')}</option>)}
          <option value="other">Other amount</option>
        </select>
      )}
    </div>
  )
}
