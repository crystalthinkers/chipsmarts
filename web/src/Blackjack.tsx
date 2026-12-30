import { useEffect, useMemo, useRef, useState } from 'react'
import { api, message, pct } from './api'
import { Card, Chips, Coach, CoachSwitch, Meter, shuffle, usePace } from './cards'
import { Head, useLearn } from './Head'
import { usePrefs } from './prefs'
import { Broke, money, settle, signed, useWallet } from './wallet'

type Move = 'hit' | 'stand' | 'double' | 'split'
type Advice = { total: number; soft: boolean; choices: { move: Move; ev: number; win: number; push: number }[]; why: string; dealerBust: number }
type Chart = { hard: [string, Move[]][]; soft: [string, Move[]][]; pairs: [string, Move[]][]; houseEdge: number }
type Hand = { cards: number[]; bet: number; done: boolean }
type Phase = 'bet' | 'play' | 'dealer' | 'done'

const DECKS = 6
const LABEL: Record<Move, string> = { hit: 'Hit', stand: 'Stand', double: 'Double', split: 'Split' }
/** 1 for an ace up to 13 for a king. */
const rank = (c: number) => (c % 13 === 12 ? 1 : (c % 13) + 2)
const value = (c: number) => Math.min(rank(c), 10)

function count(cards: number[]) {
  const hard = cards.reduce((a, c) => a + value(c), 0), soft = hard <= 11 && cards.some(c => rank(c) === 1)
  return { total: soft ? hard + 10 : hard, soft }
}
const natural = (cards: number[]) => cards.length === 2 && count(cards).total === 21

export function Blackjack() {
  const learn = useLearn()
  const wallet = useWallet(), pace = usePace()
  const [rules, setRules] = useState({ dealerHitsSoft17: false, sixToFive: false })
  const [phase, setPhase] = useState<Phase>('bet')
  const [bet, setBet] = useState(0)
  const [hands, setHands] = useState<Hand[]>([])
  const [dealer, setDealer] = useState<number[]>([])
  const [active, setActive] = useState(0)
  const [advice, setAdvice] = useState<Advice>()
  const coach = usePrefs().coach
  const [slip, setSlip] = useState<string>()
  const [score, setScore] = useState({ right: 0, total: 0 })
  const [results, setResults] = useState<{ text: string; net: number }[]>([])
  const [error, setError] = useState('')
  const [chart, setChart] = useState<Chart>()
  const shoe = useRef<number[]>([])
  const draw = () => {
    if (!shoe.current.length) shoe.current = shuffle(DECKS)
    return shoe.current.pop()!
  }

  const hand = phase === 'play' ? hands[active] : undefined
  const staked = phase === 'bet' ? bet : phase === 'done' ? 0 : hands.reduce((a, h) => a + h.bet, 0)
  const spare = wallet.balance - staked
  const canDouble = !!hand && hand.cards.length === 2 && spare >= hand.bet
  const canSplit = canDouble && hands.length === 1 && value(hand.cards[0]) === value(hand.cards[1])

  useEffect(() => {
    const stop = new AbortController()
    api<Chart>('/game', 'POST', { ask: 'blackjackchart', rules }, stop.signal).then(setChart, e => !stop.signal.aborted && setError(message(e)))
    return () => stop.abort()
  }, [rules])

  useEffect(() => {
    setAdvice(undefined)
    if (!hand) return
    const stop = new AbortController()
    api<Advice>('/game', 'POST', { ask: 'blackjack', cards: hand.cards.map(rank), up: rank(dealer[0]), rules, canDouble, canSplit }, stop.signal)
      .then(a => { setAdvice(a); setError('') }, e => !stop.signal.aborted && setError(message(e)))
    return () => stop.abort()
  }, [phase, active, hand?.cards.length, hands.length])

  // A new session clears the table.
  const session = useRef(wallet)
  useEffect(() => {
    const before = session.current
    session.current = wallet
    if (wallet !== before && wallet.rounds === 0) { setPhase('bet'); setBet(0); setHands([]); setDealer([]); setResults([]); setSlip(undefined) }
  }, [wallet])

  const finish = (all: Hand[], table: number[]) => {
    const theirs = count(table).total, dealt = natural(table)
    const out = all.map(h => {
      const mine = count(h.cards).total
      if (mine > 21) return { text: 'Bust', net: -h.bet }
      if (all.length === 1 && natural(h.cards) && !dealt) return { text: 'Blackjack', net: h.bet * (rules.sixToFive ? 1.2 : 1.5) }
      if (dealt && !(all.length === 1 && natural(h.cards))) return { text: 'Dealer has blackjack', net: -h.bet }
      if (theirs > 21) return { text: 'Dealer busts', net: h.bet }
      return mine > theirs ? { text: 'You win', net: h.bet } : mine < theirs ? { text: 'Dealer wins', net: -h.bet } : { text: 'Push', net: 0 }
    })
    settle('blackjack', out.reduce((a, r) => a + r.net, 0))
    setResults(out)
    setPhase('done')
  }
  const dealerTurn = (all: Hand[], table: number[]) => {
    setPhase('dealer')
    const { total, soft } = count(table)
    const draws = total < 17 || (total === 17 && soft && rules.dealerHitsSoft17)
    if (!draws || all.every(h => count(h.cards).total > 21)) return pace(() => finish(all, table), 650)
    pace(() => { const next = [...table, draw()]; setDealer(next); dealerTurn(all, next) }, 750)
  }
  const deal = (bet: number) => {
    if (!bet || bet > wallet.balance) return
    setBet(bet)
    if (shoe.current.length < DECKS * 13) shoe.current = shuffle(DECKS)
    const [a, up, b, hole] = [draw(), draw(), draw(), draw()]
    const first: Hand[] = [{ cards: [a, b], bet, done: false }], table = [up, hole]
    setHands(first); setDealer(table); setActive(0); setResults([]); setSlip(undefined)
    if (natural(first[0].cards) || natural(table)) { setPhase('dealer'); pace(() => finish(first, table), 900) } else setPhase('play')
  }
  const act = (move: Move) => {
    if (!hand) return
    const best = advice?.choices[0], mine = advice?.choices.find(c => c.move === move)
    if (best && mine) {
      const right = best.ev - mine.ev < 0.0005
      setScore(s => ({ right: s.right + (right ? 1 : 0), total: s.total + 1 }))
      setSlip(right ? undefined : `${LABEL[best.move]} was better. ${advice!.why}`)
    }
    let all = [...hands]
    if (move === 'split') {
      const aces = rank(hand.cards[0]) === 1
      all = hand.cards.map(c => {
        const cards = [c, draw()]
        return { cards, bet: hand.bet, done: aces || count(cards).total === 21 }
      })
    } else {
      const cards = move === 'stand' ? hand.cards : [...hand.cards, draw()]
      all[active] = { cards, bet: move === 'double' ? hand.bet * 2 : hand.bet, done: move !== 'hit' || count(cards).total >= 21 }
    }
    setHands(all)
    const next = all.findIndex(h => !h.done)
    if (next < 0) dealerTurn(all, dealer)
    else setActive(next)
  }
  const change = () => { setPhase('bet'); setHands([]); setDealer([]); setResults([]); setBet(0) }
  const same = Math.min(bet, Math.floor(wallet.balance))

  const best = advice?.choices[0]
  const shown = phase === 'play' ? dealer.slice(0, 1) : dealer
  const net = results.reduce((a, r) => a + r.net, 0)
  // Where the current hand sits on the chart.
  const spot = useMemo(() => {
    if (!hand || hand.cards.length !== 2) return ''
    const [a, b] = hand.cards.map(value).sort((x, y) => x - y), t = count(hand.cards), col = value(dealer[0]) === 1 ? 9 : value(dealer[0]) - 2
    const row = a === b ? (a === 1 ? 'A, A' : `${a}, ${a}`) : t.soft ? `A, ${b}` : String(Math.min(17, t.total))
    return row + '|' + col
  }, [hand, dealer])

  return (
    <>
      <header className={learn ? 'band hero slim' : 'band hero'}>
        <Head title="Blackjack" home="/blackjack">{!learn && <CoachSwitch />}</Head>
        {!learn && <>
        {error && <p className="mt-3 rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
        <div className="game">
          <div className="baize green">
            <div className="row">
              <p>Dealer {shown.length > 0 && <b>{phase === 'play' ? (value(dealer[0]) === 1 ? 'shows an ace' : `shows ${value(dealer[0])}`) : count(dealer).total}</b>}</p>
              <div className="hand">{dealer.length ? dealer.map((c, i) => <Card key={i} card={phase === 'play' && i === 1 ? undefined : c} />) : <><Card /><Card /></>}</div>
            </div>
            <p className="rule">{rules.sixToFive ? 'Blackjack pays 6 to 5' : 'Blackjack pays 3 to 2'}. Dealer {rules.dealerHitsSoft17 ? 'hits' : 'stands on'} soft 17.</p>
            <div className="row">
              {hands.length ? (
                <div className="flex flex-wrap justify-center gap-x-8 gap-y-3">
                  {hands.map((h, i) => {
                    const t = count(h.cards), r = results[i]
                    return (
                      <div key={i} className={`mine ${phase === 'play' && hands.length > 1 && i === active ? 'turn' : ''}`}>
                        <div className="hand">{h.cards.map((c, j) => <Card key={j} card={c} glow={r && r.net > 0} />)}</div>
                        <p><b>{t.soft && t.total < 21 ? `Soft ${t.total}` : t.total}</b> for {money(h.bet)}{r && <strong className={r.net > 0 ? 'up' : r.net < 0 ? 'down' : ''}>{r.text}{r.net ? `, ${signed(r.net)}` : ''}</strong>}</p>
                      </div>
                    )
                  })}
                </div>
              ) : <div className="stake"><b>{bet ? money(bet) : 'Place your bet'}</b>{bet ? 'is your bet' : 'Tap the chips below'}</div>}
            </div>
          </div>

          <div className="grid content-start gap-3">
            {wallet.balance < 1 && phase !== 'play' && phase !== 'dealer' ? <Broke />
            : phase === 'play' && advice && coach ? (
              <Coach>
                <h2>{LABEL[best!.move]}</h2>
                <p>{advice.why}</p>
                {advice.choices.map((c, i) => <Meter key={c.move} name={LABEL[c.move]} share={c.win} best={i === 0} note={`${signed(Math.round(c.ev * 100))} per $100`} />)}
                <p className="fine">Chance to win with each move, and the average result. The dealer goes bust {pct(advice.dealerBust)} of the time.</p>
              </Coach>
            ) : phase === 'play' ? <Coach><h2>Your move</h2><p>{slip ?? 'Decide for yourself. The coach will tell you when another move was better.'}</p></Coach>
            : phase === 'dealer' ? <Coach><h2>Dealer's turn</h2><p>{slip ?? (natural(dealer) ? 'The dealer checks for blackjack.' : `The dealer must draw until reaching 17.`)}</p></Coach>
            : phase === 'done' ? <Coach tone={net > 0 ? 'good' : undefined}><h2>{net > 0 ? `You won ${money(net)}` : net < 0 ? `You lost ${money(net)}` : 'Your bet comes back'}</h2><p>{slip ?? (score.total ? 'Every choice in that hand was the best one.' : 'No choices to make that time.')}</p></Coach>
            : <Coach><h2>Get closer to 21 than the dealer</h2><p>Go over 21 and you lose. Face cards count as 10, and an ace counts as 1 or 11.</p></Coach>}
            {score.total > 0 && <p className="text-soft"><b className="text-[21px] text-white">{score.right} of {score.total}</b> best moves so far</p>}
          </div>
        </div>
        {wallet.balance >= 1 && (
          <div className="dock">
            {phase === 'bet' ? <>
              <Chips onPick={n => setBet(bet + n)} off={n => bet + n > wallet.balance} />
              <button data-key="c" disabled={!bet} onClick={() => setBet(0)}>Clear</button>
              <button className="go spin" disabled={!bet} data-key="space" onClick={() => deal(bet)}>Deal{bet ? ` for ${money(bet)}` : ''}</button>
            </> : phase === 'done' ? <>
              <button data-key="c" onClick={change}>Change bet</button>
              <button className="go spin" data-key="space" onClick={() => deal(same)}>Deal again for {money(same)}</button>
            </> : (['hit', 'stand', 'double', 'split'] as const).map(m => (
              <button key={m} data-key={m === 'split' ? 'p' : m[0]} className={`move ${coach && best?.move === m ? 'go' : ''}`} disabled={phase !== 'play' || (m === 'double' && !canDouble) || (m === 'split' && !canSplit)} onClick={() => act(m)}>{LABEL[m]}{coach && <small>{phase === 'play' && advice?.choices.some(c => c.move === m) ? `wins ${pct(advice.choices.find(c => c.move === m)!.win)}` : '\u00a0'}</small>}</button>
            ))}
          </div>
        )}
        </>}
      </header>
      {learn && <>

      <section className="band white">
        <h2>The best move for every hand</h2>
        <p className="mt-3 text-lg text-soft">Find your hand on the left and the dealer's card along the top. {chart && <>Follow the chart and the house keeps about <b className="text-ink">{pct(chart.houseEdge, 2)}</b> of your bets, far less than the 2.70% on a European roulette wheel.</>}</p>
        <div className="my-5 flex flex-wrap gap-2.5">
          <div className="choice flex" role="group" aria-label="Blackjack pays"><button aria-pressed={!rules.sixToFive} disabled={phase === 'play' || phase === 'dealer'} onClick={() => setRules({ ...rules, sixToFive: false })}>Pays 3 to 2</button><button aria-pressed={rules.sixToFive} disabled={phase === 'play' || phase === 'dealer'} onClick={() => setRules({ ...rules, sixToFive: true })}>Pays 6 to 5</button></div>
          <div className="choice flex" role="group" aria-label="Dealer on soft 17"><button aria-pressed={!rules.dealerHitsSoft17} disabled={phase === 'play' || phase === 'dealer'} onClick={() => setRules({ ...rules, dealerHitsSoft17: false })}>Dealer stands on soft 17</button><button aria-pressed={rules.dealerHitsSoft17} disabled={phase === 'play' || phase === 'dealer'} onClick={() => setRules({ ...rules, dealerHitsSoft17: true })}>Dealer hits it</button></div>
        </div>
        {chart && <>
          <div className="mb-3 flex flex-wrap gap-x-5 gap-y-2 text-[15px]">{([['hit', 'H'], ['stand', 'S'], ['double', 'D'], ['split', 'P']] as const).map(([m, k]) => <span key={m} className="flex items-center gap-2"><i className={`key ${m}`}>{k}</i>{LABEL[m]}</span>)}</div>
          <div className="charts">
            {([['Hard hands', chart.hard], ['Hands with an ace', chart.soft], ['Pairs', chart.pairs]] as const).map(([title, rows]) => (
              <table key={title}><caption>{title}</caption>
                <thead><tr><th scope="col">You</th>{['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'].map(u => <th scope="col" key={u}>{u}</th>)}</tr></thead>
                <tbody>{rows.map(([name, moves]) => <tr key={name}><th scope="row">{name}</th>{moves.map((m, i) => <td key={i} className={`${m} ${spot === `${name}|${i}` ? 'here' : ''}`} aria-label={LABEL[m]}>{m === 'split' ? 'P' : m[0].toUpperCase()}</td>)}</tr>)}</tbody>
              </table>
            ))}
          </div>
          <p className="mt-4 text-[15px] text-soft">If you can't double, hit instead. The exception is a hand with an ace worth 18 or more, where you stand. Odds assume a shoe large enough that the cards you've seen don't matter.</p>
        </>}
      </section>
      <section className="band yellow">
        <h2>What decides your odds</h2>
        <div className="mt-6 grid gap-7 md:grid-cols-3">
          <div><h3>Look for 3 to 2</h3><p className="mt-2">A table that pays 6 to 5 for blackjack costs you about 1.4% more of every bet. Try the switch above and watch the house edge jump.</p></div>
          <div><h3>Leave insurance alone</h3><p className="mt-2">Insurance bets that the dealer has a ten under an ace. It pays 2 to 1, but it only wins about 4 times in 13, so this table doesn't offer it.</p></div>
          <div><h3>Doubling after a loss</h3><p className="mt-2">Raising your bets doesn't change the odds here any more than it does in roulette. The moves you make are what count.</p></div>
        </div>
      </section>
      </>}
    </>
  )
}
