import { useEffect, useRef, type ReactNode } from 'react'
import { usePrefs } from './prefs'
import { tray } from './money'
import { StartWith, useWallet } from './wallet'

/** Cards are 0 to 51: card % 13 is the rank from two up to ace, and card / 13 is the suit. */
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']
const NAMES = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace']
const SUITS = ['clubs', 'diamonds', 'hearts', 'spades']
const PATHS = [
  'M12 2.500a4.600 4.600 0 0 0-3.900 7A4.700 4.700 0 1 0 11 16.800c-.2 2-1 3.500-2.700 4.700h7.400c-1.700-1.200-2.500-2.700-2.700-4.700a4.700 4.700 0 1 0 2.900-7.300A4.600 4.600 0 0 0 12 2.500z',
  'M12 2l7 10-7 10-7-10z',
  'M12 21.500C5 15.500 2.500 12 2.500 8.300A5 5 0 0 1 12 6a5 5 0 0 1 9.500 2.300C21.500 12 19 15.500 12 21.500z',
  'M12 2.500C7 7.500 3 10.500 3 14.200a4.300 4.300 0 0 0 8 2.200c-.2 2.200-1 3.700-2.700 5.100h7.400c-1.700-1.400-2.500-2.900-2.700-5.100a4.300 4.300 0 0 0 8-2.200C21 10.500 17 7.500 12 2.500z',
]
export const cardName = (c: number) => `${NAMES[c % 13]} of ${SUITS[Math.floor(c / 13)]}`

/** A playing card. No card means it lies face down. */
export function Card({ card, small, glow }: { card?: number; small?: boolean; glow?: boolean }) {
  if (card === undefined) return <div className={`card back ${small ? 'small' : ''}`} role="img" aria-label="Face-down card" />
  const suit = Math.floor(card / 13)
  return (
    <div className={`card ${suit === 1 || suit === 2 ? 'warm' : ''} ${small ? 'small' : ''} ${glow ? 'glow' : ''}`} role="img" aria-label={cardName(card)}>
      <b>{RANKS[card % 13]}</b><svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[suit]} /></svg>
    </div>
  )
}

/** Shuffled cards from a number of decks. */
export function shuffle(decks: number) {
  const cards = Array.from({ length: decks * 52 }, (_, i) => i % 52), random = new Uint32Array(cards.length)
  crypto.getRandomValues(random)
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor((random[i] / 2 ** 32) * (i + 1))
    ;[cards[i], cards[j]] = [cards[j], cards[i]]
  }
  return cards
}

/** Runs steps after a pause, and forgets them if the player leaves the table. */
export function usePace() {
  const timers = useRef(new Set<number>())
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  return (step: () => void, wait = 520) => {
    const t = window.setTimeout(() => { timers.current.delete(t); step() }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 40 : wait)
    timers.current.add(t)
  }
}

/** The chips a player can pick from, sized to the wallet. */
export const useChips = () => {
  const own = usePrefs().chips
  return own ?? tray(useWallet().start).chips
}
export function Chips({ onPick, off, selected }: { onPick: (n: number) => void; off?: (n: number) => boolean; selected?: number }) {
  return (
    <div className="values flex gap-2" role="group" aria-label="Chips">
      {useChips().map(v => <button key={v} type="button" className={'chip v' + v} aria-pressed={selected === undefined ? undefined : v === selected} disabled={off?.(v)} aria-label={selected === undefined ? `Bet $${v} more` : `$${v} chip`} onClick={() => onPick(v)}>{v}</button>)}
    </div>
  )
}

export function Head({ title, id, coach, setCoach }: { title: string; id: string; coach?: boolean; setCoach?: (on: boolean) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
      <h1 className="text-[clamp(28px,3.3vw,46px)]">{title}</h1>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <StartWith id={id} />
        {setCoach && <label className="auto"><input type="checkbox" checked={coach} onChange={e => setCoach(e.target.checked)} />Coach me</label>}
      </div>
    </div>
  )
}

/** The coach's box beside a table. */
export const Coach = ({ children, tone }: { children: ReactNode; tone?: 'good' | 'bad' }) => <aside className={`coach ${tone ?? ''}`} aria-live="polite">{children}</aside>

/** One labelled bar in the coach's box. */
export function Meter({ name, share, note, best }: { name: string; share: number; note: string; best?: boolean }) {
  return <div className={best ? 'meter best' : 'meter'}><span>{name}</span><i><s style={{ width: Math.max(0, Math.min(1, share)) * 100 + '%' }} /></i><b>{(share * 100).toFixed(0)}%</b><small>{note}</small></div>
}
