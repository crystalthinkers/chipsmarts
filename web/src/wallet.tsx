import { useRef, useState, useSyncExternalStore } from 'react'
import { setPref, usePrefs } from './prefs'
import { resultSound } from './sound'

export type Game = 'roulette' | 'blackjack' | 'poker' | 'video poker' | 'baccarat' | 'slots'
const GAMES: Game[] = ['roulette', 'blackjack', 'poker', 'video poker', 'baccarat', 'slots']
type Score = { rounds: number; net: number }
export type Wallet = { start: number; balance: number; rounds: number; points: number[]; high: number; low: number; games: Record<Game, Score> }

const KEY = 'chipsmarts-wallet'
export const LEAST = 20, MOST = 1_000_000
const PRESETS = [50, 100, 200, 500, 1000, 2000, 5000, 10000]
const valid = (n: number) => Number.isInteger(n) && n >= LEAST && n <= MOST
const cents = (n: number) => Math.round(n * 100) / 100
const open = (start: number): Wallet => ({ start, balance: start, rounds: 0, points: [start], high: start, low: start, games: Object.fromEntries(GAMES.map(g => [g, { rounds: 0, net: 0 }])) as Record<Game, Score> })

function restore(): Wallet {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Wallet | null
    const good = w && valid(w.start) && [w.balance, w.high, w.low, w.rounds].every(n => Number.isFinite(n) && n >= 0) && Array.isArray(w.points) && w.points.every(Number.isFinite)
    if (good) return { ...w, games: Object.fromEntries(GAMES.map(g => {
      const s = w.games?.[g]
      return [g, s && Number.isFinite(s.net) && Number.isFinite(s.rounds) ? s : { rounds: 0, net: 0 }]
    })) as Record<Game, Score> }
  } catch { /* storage is optional */ }
  return open(1000)
}
let wallet = restore()
const listeners = new Set<() => void>()
function save(next: Wallet) {
  wallet = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* storage is optional */ }
  listeners.forEach(f => f())
}

/** The session wallet: play money shared by every game and remembered in this browser. */
export const getWallet = () => wallet
export const useWallet = () => useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, getWallet)
export const newSession = (start: number) => { if (valid(start)) save(open(start)) }
/** Records one finished round. */
export const settle = (game: Game, net: number) => settleMany(game, [net])
/** Records several rounds at once. */
export function settleMany(game: Game, nets: number[]) {
  resultSound(cents(nets.reduce((a, n) => a + n, 0)))
  const g = wallet.games[game], run: number[] = []
  let balance = wallet.balance
  for (const n of nets) run.push((balance = Math.max(0, cents(balance + n))))
  // Long sessions keep every other point, so the line stays small.
  let points = [...wallet.points, ...run]
  while (points.length > 240) points = points.filter((_, i) => i % 2 === 0 || i === points.length - 1)
  save({
    ...wallet, balance, rounds: wallet.rounds + nets.length, high: Math.max(wallet.high, ...run), low: Math.min(wallet.low, ...run), points,
    games: { ...wallet.games, [game]: { rounds: g.rounds + nets.length, net: cents(g.net + nets.reduce((a, n) => a + n, 0)) } },
  })
}

export const money = (n: number) => '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(cents(n)) ? 0 : 2, maximumFractionDigits: 2 })
export const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + money(n)

/** Picks a starting amount. Choosing one opens a new session. */
export function StartWith({ id, label = 'Start with' }: { id: string; label?: string }) {
  const { start } = useWallet()
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const ok = valid(Number(text))
  return (
    <div className="money">
      <label htmlFor={id}>{label}</label>
      {typing ? (
        <form onSubmit={e => { e.preventDefault(); if (ok) { newSession(Number(text)); setTyping(false) } }}>
          <span>$</span>
          <input id={id} type="number" inputMode="numeric" min={LEAST} max={MOST} step={1} autoFocus value={text} aria-invalid={text !== '' && !ok} placeholder="750"
            title={`A whole amount from $${LEAST} to $${MOST.toLocaleString('en-US')}`} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Escape' && setTyping(false)} />
          <button disabled={!ok}>Set</button>
        </form>
      ) : (
        <select id={id} value={start} onChange={e => { if (e.target.value === 'other') { setText(''); setTyping(true) } else newSession(Number(e.target.value)) }}>
          {[...new Set([...PRESETS, start])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{money(n)}</option>)}
          <option value="other">Other amount</option>
        </select>
      )}
    </div>
  )
}

export function Line({ points, start }: { points: number[]; start: number }) {
  const w = 400, h = 130, most = Math.max(...points, start), least = Math.min(...points, start), pad = (most - least) * 0.06 || 1, low = least - pad, span = most - least + 2 * pad
  const x = (i: number) => (points.length < 2 ? 0 : (i / (points.length - 1)) * (w - 12)) + 6, y = (v: number) => h - 8 - ((v - low) / span) * (h - 16)
  const last = points[points.length - 1], tone = last < start ? 'var(--color-chip)' : 'var(--color-win)'
  return (
    <svg className="w-full" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Your wallet over this session">
      <path d={`M0 ${y(start)}H${w}`} stroke="#a9afd6" strokeWidth="1.5" strokeDasharray="5 5" />
      <path d={'M' + points.map((v, i) => x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('L')} fill="none" stroke={tone} strokeWidth="3" strokeLinejoin="round" />
      <circle cx={x(points.length - 1)} cy={y(last)} r="6" fill={tone} />
    </svg>
  )
}

/** Turns the sound effects on or off. */
export function SoundButton() {
  const on = usePrefs().sound
  return (
    <button type="button" className="customise mute" aria-label={on ? 'Turn sound off' : 'Turn sound on'} title={on ? 'Turn sound off' : 'Turn sound on'} onClick={() => setPref('sound', !on)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={'M4 9.5v5h3.5L12 18.500v-13L7.500 9.500zM' + (on ? '15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11' : '16 9.500l5 5M21 9.500l-5 5')} /></svg>
    </button>
  )
}

/** The wallet in the header, and the session behind it. */
export function WalletButton() {
  const w = useWallet(), box = useRef<HTMLDialogElement>(null)
  const net = cents(w.balance - w.start), change = Math.round((net / w.start) * 100)
  const tone = net > 0 ? 'up' : net < 0 ? 'down' : ''
  return (
    <>
      <button type="button" className="wallet" onClick={() => box.current?.showModal()} aria-label={`Wallet: ${money(w.balance)}, ${net < 0 ? 'down' : 'up'} ${money(net)} this session`}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.500 5H17v3M4 7.500V17a2.500 2.500 0 0 0 2.500 2.500H20V8H4.500M20 11.500h-4a2 2 0 0 0 0 4.500h4" /></svg>
        <b>{money(w.balance)}</b>{net !== 0 && <span className={tone}>{signed(net)}</span>}
      </button>
      <dialog ref={box} aria-labelledby="wallet-title" onClick={e => e.target === e.currentTarget && e.currentTarget.close()}>
        <div className="sheet">
          <header><h2 id="wallet-title" className="text-[27px]">Your wallet</h2><button type="button" className="go" onClick={() => box.current?.close()}>Done</button></header>
          <p className="text-[17px]">You started with {money(w.start)} and have</p>
          <p className="sum">{money(w.balance)} <span className={tone}>{net ? `${signed(net)} (${change > 0 ? '+' : ''}${change}%)` : 'level'}</span></p>
          {w.rounds > 0 ? <Line points={w.points} start={w.start} /> : <p className="text-soft">Play a round and your wallet's ups and downs will show here.</p>}
          <div className="grid grid-cols-3 gap-3 text-[15px] text-soft">
            <div><b className="block text-[20px] text-ink">{money(w.high)}</b>highest</div><div><b className="block text-[20px] text-ink">{money(w.low)}</b>lowest</div><div><b className="block text-[20px] text-ink">{w.rounds}</b>{w.rounds === 1 ? 'round' : 'rounds'}</div>
          </div>
          {GAMES.filter(g => w.games[g].rounds).map(g => (
            <div key={g} className="flex justify-between border-t border-rule pt-3"><span>{g[0].toUpperCase() + g.slice(1)}, {w.games[g].rounds} {w.games[g].rounds === 1 ? 'round' : 'rounds'}</span><b className={w.games[g].net > 0 ? 'up' : w.games[g].net < 0 ? 'down' : ''}>{signed(w.games[g].net)}</b></div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
            <StartWith id="wallet-start" label="New session with" />
            <button type="button" onClick={() => newSession(w.start)}>Start over</button>
          </div>
        </div>
      </dialog>
    </>
  )
}

/** Shown when the wallet can't cover the smallest bet. */
export function Broke() {
  const w = useWallet()
  return (
    <div className="lesson" role="status">
      <h2 className="text-[26px]">That's the session</h2>
      <p>{money(w.start)} lasted {w.rounds} {w.rounds === 1 ? 'round' : 'rounds'}, and the best you had was {money(w.high)}. Smaller bets would have made it last longer.</p>
      <div className="flex flex-wrap items-center gap-3"><button className="go" onClick={() => newSession(w.start)}>Start again with {money(w.start)}</button><StartWith id="broke-start" label="or with" /></div>
    </div>
  )
}
