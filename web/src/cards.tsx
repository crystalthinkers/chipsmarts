import { useEffect, useRef, type ReactNode } from 'react'
import { setPref, usePrefs } from './prefs'
import { tray } from './money'
import { cardSound, chipSound } from './sound'
import { Line, money, useWallet } from './wallet'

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
  useEffect(() => { if (card !== undefined && !small) cardSound() }, [])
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

/** Runs steps after a pause. If the player leaves the table, the rest runs at once, so a round that has started still counts. */
export function usePace() {
  const waiting = useRef(new Map<number, () => void>()), gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      const steps = [...waiting.current]
      waiting.current.clear()
      steps.forEach(([t, step]) => { clearTimeout(t); step() })
    }
  }, [])
  return (step: () => void, wait = 520) => {
    if (gone.current) return step()
    const t = window.setTimeout(() => { waiting.current.delete(t); step() }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 40 : wait)
    waiting.current.set(t, step)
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
      {useChips().map(v => <button key={v} type="button" className={'chip v' + v} aria-pressed={selected === undefined ? undefined : v === selected} disabled={off?.(v)} aria-label={selected === undefined ? `Bet $${v} more` : `$${v} chip`} onClick={() => { chipSound(); onPick(v) }}>{v}</button>)}
    </div>
  )
}

/** Turns the coach's advice on or off. */
export const CoachSwitch = () => <label className="auto"><input type="checkbox" checked={usePrefs().coach} onChange={e => setPref('coach', e.target.checked)} />Coach</label>

/** The coach's box beside a table. */
export const Coach = ({ children, tone }: { children: ReactNode; tone?: 'good' | 'bad' }) => <aside className={`coach ${tone ?? ''}`} aria-live="polite">{children}</aside>

/** One labelled bar in the coach's box. */
export function Meter({ name, share, note, best }: { name: string; share: number; note: string; best?: boolean }) {
  return <div className={best ? 'meter best' : 'meter'}><span>{name}</span><i><s style={{ width: Math.max(0, Math.min(1, share)) * 100 + '%' }} /></i><b>{(share * 100).toFixed(0)}%</b><small>{note}</small></div>
}

/** A random seed for the engine, up to 53 bits. */
export const bigSeed = () => { const [a, b] = crypto.getRandomValues(new Uint32Array(2)); return a * 2 ** 21 + (b >>> 11) }

const TIMES = [1, 10, 50, 100, 500]
/** The main button with a "how many rounds" picker attached. */
export function Launch({ times, setTimes, label, many, busy, off, onGo }: { times: number; setTimes: (n: number) => void; label: string; many: string; busy?: boolean; off?: boolean; onGo: () => void }) {
  return (
    <div className="launch">
      <button className="go spin" data-key="space" disabled={busy || off} onClick={onGo}>{label}</button>
      <select aria-label={many} title={many} value={times} disabled={busy} onChange={e => setTimes(Number(e.target.value))}>{TIMES.map(n => <option key={n} value={n}>×{n}</option>)}</select>
    </div>
  )
}

const BETS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000]
/** Steps the bet up and down through round amounts. */
export function BetSize({ bet, setBet, off }: { bet: number; setBet: (n: number) => void; off?: boolean }) {
  const { balance } = useWallet(), up = BETS.find(b => b > bet), down = [...BETS].reverse().find(b => b < bet)
  return (
    <div className="adjust" role="group" aria-label="Bet size">
      <button aria-label="Smaller bet" disabled={off || !down} onClick={() => setBet(down!)}>−</button>
      <span><b>{money(bet)}</b>a round</span>
      <button aria-label="Bigger bet" disabled={off || !up || up > balance} onClick={() => setBet(up!)}>+</button>
    </div>
  )
}

/** The result of many rounds in one go. */
export function RunCard({ title, points, stats, note, children }: { title: string; points: number[]; stats: [string, string][]; note?: string; children: ReactNode }) {
  return (
    <div className="lesson" role="status">
      <h2 className="text-[26px]">{title}</h2>
      <Line points={points} start={points[0]} />
      <div className="grid grid-cols-2 gap-3 text-[15px] leading-tight text-soft">{stats.map(([a, b]) => <div key={b}><b className="block text-[20px] text-ink">{a}</b>{b}</div>)}</div>
      {note && <p>{note}</p>}
      <div className="flex flex-wrap gap-2.5">{children}</div>
    </div>
  )
}
/** Adds up a run from what each bet of 1 paid, stopping when the wallet can't cover the next bet. */
export function tally(pays: number[], bet: number, balance: number) {
  const points = [balance], nets: number[] = []
  for (const p of pays) {
    const left = points[points.length - 1]
    if (left < bet) break
    const net = Math.round((p - 1) * bet * 100) / 100
    nets.push(net)
    points.push(Math.round((left + net) * 100) / 100)
  }
  return { points, nets, net: Math.round((points[points.length - 1] - balance) * 100) / 100, high: Math.max(...points), low: Math.min(...points) }
}
