import { useEffect, useRef, useState } from 'react'
import { api, message, pct } from './api'
import { Card, Chips, Coach, CoachSwitch, Meter, shuffle, useChips, usePace } from './cards'
import { Head, useLearn } from './Head'
import { usePrefs } from './prefs'
import { chipSound } from './sound'
import { Broke, money, settle, useWallet } from './wallet'

type Side = 'player' | 'banker' | 'tie'
type Bet = { side: Side; win: number; push: number; houseEdge: number }
type Round = { player: number[]; banker: number[]; totals: [number, number]; winner: Side; why: string }
type Bets = Record<Side, number>
type Phase = 'bet' | 'deal' | 'done'

const NONE: Bets = { player: 0, banker: 0, tie: 0 }
const NAME: Record<Side, string> = { player: 'Player', banker: 'Banker', tie: 'Tie' }
const PAYS: Record<Side, number> = { player: 1, banker: 0.95, tie: 8 }
const PAYS_TEXT: Record<Side, string> = { player: '1 to 1', banker: '0.95 to 1', tie: '8 to 1' }
const points = (c: number) => (c % 13 === 12 ? 1 : c % 13 >= 8 ? 0 : (c % 13) + 2)
const total = (cards: number[]) => cards.reduce((a, c) => a + points(c), 0) % 10

export function Baccarat() {
  const learn = useLearn()
  const wallet = useWallet(), pace = usePace(), chips = useChips()
  const [phase, setPhase] = useState<Phase>('bet')
  const [bets, setBets] = useState<Bets>(NONE)
  const [chip, setChip] = useState(chips[1] ?? chips[0])
  const [round, setRound] = useState<Round>()
  const [seen, setSeen] = useState(0) // cards turned over so far
  const [past, setPast] = useState<Side[]>([])
  const [odds, setOdds] = useState<Bet[]>()
  const [net, setNet] = useState(0)
  const coach = usePrefs().coach
  const [error, setError] = useState('')
  const shoe = useRef<number[]>([])
  const staked = bets.player + bets.banker + bets.tie

  useEffect(() => { api<Bet[]>('/game', 'POST', { ask: 'baccaratodds' }).then(setOdds, e => setError(message(e))) }, [])
  useEffect(() => { if (!chips.includes(chip)) setChip(chips[1] ?? chips[0]) }, [chips.join()])
  const session = useRef(wallet)
  useEffect(() => {
    const before = session.current
    session.current = wallet
    if (wallet !== before && wallet.rounds === 0) { setPhase('bet'); setBets(NONE); setRound(undefined); setPast([]) }
  }, [wallet])

  const put = (side: Side) => {
    if (phase !== 'deal') chipSound()
    if (phase === 'done') { setPhase('bet'); setRound(undefined); if (chip <= wallet.balance) setBets({ ...NONE, [side]: chip }); return }
    if (phase === 'bet' && staked + chip <= wallet.balance) setBets({ ...bets, [side]: bets[side] + chip })
  }
  const deal = async () => {
    if (phase === 'deal' || !staked || staked > wallet.balance) return
    if (shoe.current.length < 60) shoe.current = shuffle(8)
    setPhase('deal'); setSeen(0); setRound(undefined)
    try {
      const top = shoe.current.slice(-6).reverse()
      const r = await api<Round>('/game', 'POST', { ask: 'baccarat', cards: top })
      const used = r.player.length + r.banker.length
      shoe.current.length -= used
      setRound(r)
      const turn = (n: number) => pace(() => {
        setSeen(n)
        if (n < used) return turn(n + 1)
        pace(() => {
          const won = r.winner === 'tie' ? bets.tie * PAYS.tie : bets[r.winner] * PAYS[r.winner] - staked + bets[r.winner]
          const result = Math.round(won * 100) / 100
          settle('baccarat', result); setNet(result); setPast(p => [r.winner, ...p].slice(0, 24)); setPhase('done')
        }, 500)
      }, n > 4 ? 800 : 380)
      turn(1)
    } catch (e) { setError(message(e)); setPhase('bet') }
  }
  // Cards turn over in the order they're dealt: player, banker, player, banker, then the third cards.
  const up = (side: 'player' | 'banker') => {
    if (!round) return []
    const first = side === 'player' ? [1, 3, 5] : [2, 4, round.player.length === 3 ? 6 : 5]
    return round[side].filter((_, i) => seen >= first[i])
  }
  const spot = (side: Side) => {
    const o = odds?.find(b => b.side === side)
    return (
      <button key={side} type="button" data-key={side[0]} className={`spot ${side} ${phase === 'done' && round?.winner === side ? 'won' : ''}`} disabled={phase === 'deal'} onClick={() => put(side)}
        aria-label={`${NAME[side]}, pays ${PAYS_TEXT[side]}${bets[side] ? `, ${money(bets[side])} bet` : ''}`}>
        <b>{NAME[side]}</b><span>pays {PAYS_TEXT[side]}</span>{coach && o && <span>wins {pct(o.win, 1)}</span>}
        <em className={bets[side] ? '' : 'none'}>{bets[side] ? money(bets[side]) : 'No bet'}</em>
      </button>
    )
  }

  return (
    <>
      <header className={learn ? 'band hero slim' : 'band hero'}>
        <Head title="Baccarat" home="/baccarat">{!learn && <CoachSwitch />}</Head>
        {!learn && <>
        {error && <p className="mt-3 rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
        <div className="game">
          <div className="baize navy">
            <div className="sides">
              {(['player', 'banker'] as const).map(side => {
                const cards = up(side), slots = Math.max(2, phase === 'bet' ? 2 : cards.length)
                return <div key={side} className="row"><p>{NAME[side]} <b>{cards.length ? total(cards) : ''}</b></p><div className="hand">{Array.from({ length: slots }, (_, i) => <Card key={i + (cards[i] === undefined ? 'd' : 'u')} card={cards[i]} glow={phase === 'done' && round?.winner === side} />)}</div></div>
              })}
            </div>
            <div className="spots">{(['player', 'tie', 'banker'] as const).map(spot)}</div>
          </div>
          <div className="grid content-start gap-3">
            {wallet.balance < 1 && phase !== 'deal' ? <Broke />
            : phase === 'done' ? <Coach tone={net > 0 ? 'good' : undefined}><h2>{round!.winner === 'tie' ? 'Tie' : `${NAME[round!.winner]} wins`}, {Math.max(...round!.totals)} to {Math.min(...round!.totals)}</h2><p>{net > 0 ? `You won ${money(net)}.` : net < 0 ? `You lost ${money(net)}.` : 'Your bet comes back.'} {round!.why}</p></Coach>
            : phase === 'deal' ? <Coach><h2>Closest to 9 wins</h2><p>The cards follow fixed rules, so there's nothing to decide now.</p></Coach>
            : coach && odds ? <Coach><h2>Back the banker</h2><p>It wins slightly more often, and even after its 5% commission it costs you the least.</p>{odds.map((o, i) => <Meter key={o.side} name={NAME[o.side]} share={o.win} best={i === 0} note={`house keeps ${pct(o.houseEdge, 2)}`} />)}</Coach>
            : <Coach><h2>Pick a side</h2><p>Bet on which hand will finish closer to 9, or that they'll tie.</p></Coach>}
            {past.length > 0 && <div className="road" aria-label="Past results, newest first">{past.map((s, i) => <i key={past.length - i} className={s} title={NAME[s]}>{s[0].toUpperCase()}</i>)}</div>}
          </div>
        </div>
        {wallet.balance >= 1 && (
          <div className="dock">
            <Chips onPick={setChip} selected={chip} />
            <button data-key="c" disabled={phase === 'deal' || !staked} onClick={() => { setBets(NONE); setPhase('bet'); setRound(undefined) }}>Clear</button>
            <button className="go spin" data-key="space" disabled={phase === 'deal' || !staked || staked > wallet.balance} onClick={deal}>{phase === 'done' ? `Same again for ${money(staked)}` : `Deal${staked ? ` for ${money(staked)}` : ''}`}</button>
          </div>
        )}
        <p className="mt-2 text-[15px] text-soft">Choose a chip, then tap Player, Tie or Banker.</p>
        </>}
      </header>
      {learn && <>
      <section className="band white">
        <h2>Three bets, very different prices</h2>
        <p className="mt-3 text-lg text-soft">Exact odds for eight decks. A tie returns bets on Player and Banker.</p>
        {odds && <div className="mt-6 grid gap-7 sm:grid-cols-3">{odds.map(o => <div key={o.side}><h3>{NAME[o.side]}</h3><b className="my-2 block font-display text-[clamp(38px,5.4vw,60px)] leading-none font-extrabold tracking-tight">{money(Math.round(o.houseEdge * 10000) / 100)}</b><p className="text-soft">lost per $100 bet on average. Wins {pct(o.win, 1)} of rounds{o.push ? ` and pushes ${pct(o.push, 1)}` : ''}, paying {PAYS_TEXT[o.side]}.</p></div>)}</div>}
      </section>
      <section className="band yellow">
        <h2>How a round works</h2>
        <div className="mt-6 grid gap-7 md:grid-cols-3">
          <div><h3>Count to 9</h3><p className="mt-2">Tens and face cards are worth 0 and aces 1. Only the last digit counts, so 7 and 8 make 5, not 15.</p></div>
          <div><h3>The third card is automatic</h3><p className="mt-2">Player draws on 5 or less. Banker's draw depends on its total and Player's third card. An 8 or 9 on the first two cards ends the round.</p></div>
          <div><h3>Past results don't help</h3><p className="mt-2">Casinos show long lists of old results. A run of Banker wins tells you almost nothing about the next round, just like red in roulette.</p></div>
        </div>
      </section>
      </>}
    </>
  )
}
