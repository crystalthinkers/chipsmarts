import { useRef, useSyncExternalStore } from 'react'

export type Prefs = { lines: boolean; outside: boolean; adjust: boolean; resize: boolean; keep: boolean; quick: boolean; chance: boolean; stats: boolean; chips: number[] | null }
const KEY = 'chipsmarts-table'
const DEFAULTS: Prefs = { lines: true, outside: true, adjust: true, resize: true, keep: false, quick: true, chance: true, stats: true, chips: null }
const CHIPS = [1, 2, 5, 10, 25, 50, 100, 500, 1000]
const MOST_CHIPS = 6

let prefs = DEFAULTS
try {
  const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null
  if (kept) {
    const next = { ...DEFAULTS }
    for (const k of Object.keys(DEFAULTS) as (keyof Prefs)[]) if (k !== 'chips' && typeof kept[k] === 'boolean') next[k] = kept[k]
    const chips = Array.isArray(kept.chips) ? CHIPS.filter(c => kept.chips!.includes(c)).slice(0, MOST_CHIPS) : []
    next.chips = chips.length ? chips : null
    prefs = next
  }
} catch { /* storage is optional */ }
const listeners = new Set<() => void>()
function save(next: Prefs) {
  prefs = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* storage is optional */ }
  listeners.forEach(f => f())
}
export const setPref = (key: 'keep', on: boolean) => save({ ...prefs, [key]: on })
/** What the player has chosen to see on the practice table, remembered in this browser. */
export const usePrefs = () => useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, () => prefs)

const BETS: [keyof Prefs, string, string][] = [
  ['lines', 'Lines and corners', 'Splits, streets, corners and six lines'],
  ['outside', 'Outside bets', 'Red, black, odd, even, dozens and columns'],
]
const TOOLS: [keyof Prefs, string, string][] = [
  ['adjust', 'Increase and decrease', 'Minus and plus buttons for the selected bet'],
  ['resize', 'Change all bets', 'Multiply, divide or flip every bet at once, and bet on neighbours'],
  ['quick', 'Quick bets', 'Ready-made bets to try'],
  ['chance', 'Chances and payouts', 'What each result would pay, and how likely it is'],
  ['stats', 'Running totals', 'Play money, winnings and house edge'],
]

/** suggested: the chips that suit the player's money, used until they choose their own. */
export function Customise({ suggested }: { suggested: number[] }) {
  const p = usePrefs()
  const box = useRef<HTMLDialogElement>(null)
  const chips = p.chips ?? suggested
  const row = ([key, name, about]: [keyof Prefs, string, string]) => (
    <label key={key} className="switch">
      <span><b>{name}</b>{about}</span>
      <input type="checkbox" role="switch" checked={p[key] as boolean} onChange={e => save({ ...p, [key]: e.target.checked })} />
    </label>
  )
  const flip = (c: number) => {
    const next = chips.includes(c) ? chips.filter(x => x !== c) : [...chips, c].sort((a, b) => a - b)
    if (next.length && next.length <= MOST_CHIPS) save({ ...p, chips: next })
  }
  return (
    <>
      <button type="button" className="customise" onClick={() => box.current?.showModal()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z" /></svg>Customise
      </button>
      <dialog ref={box} aria-labelledby="customise-title" onClick={e => e.target === e.currentTarget && e.currentTarget.close()}>
        <div className="sheet">
          <header><h2 id="customise-title" className="text-[27px]">Set up your table</h2><button type="button" className="go" onClick={() => box.current?.close()}>Done</button></header>
          <h3>Bets</h3>
          {BETS.map(row)}
          <h3>Tools</h3>
          {TOOLS.map(row)}
          <h3>Chips</h3>
          <p className="text-[15px] text-soft">{p.chips ? `Your own set. Choose up to ${MOST_CHIPS}.` : 'Picked to suit your starting money. Tap to choose your own.'}</p>
          <div className="flex flex-wrap gap-2.5">
            {CHIPS.map(c => <button type="button" key={c} className={`chip v${c}`} aria-pressed={chips.includes(c)} aria-label={`$${c} chip`} onClick={() => flip(c)}>{c}</button>)}
          </div>
          <button type="button" className="mt-2 justify-self-start" onClick={() => save(DEFAULTS)}>Back to the standard table</button>
        </div>
      </dialog>
    </>
  )
}
