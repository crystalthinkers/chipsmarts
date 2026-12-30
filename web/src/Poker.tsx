import { useEffect, useRef, useState } from 'react'
import { api, message, pct } from './api'
import { Card, Chips, Coach, CoachSwitch, Meter, shuffle, usePace } from './cards'
import { Head, useLearn } from './Head'
import { usePrefs } from './prefs'
import { Broke, money, settle, useWallet } from './wallet'

type Advice = { hand: string; win: number; tie: number; callEv: number; dealerPlays: number; call: boolean; why: string }
type Showdown = { player: string; dealer: string; plays: boolean; net: number; why: string }
type Phase = 'bet' | 'decide' | 'reveal' | 'done'

const c = (text: string) => text.split(' ').map(t => '23456789TJQKA'.indexOf(t[0]) + 13 * 'cdhs'.indexOf(t[1]))
const LADDER: [string, string, string][] = [
  ['Royal flush', 'Th Jh Qh Kh Ah', '100 to 1'], ['Straight flush', '5c 6c 7c 8c 9c', '20 to 1'], ['Four of a kind', '9c 9d 9h 9s Kd', '10 to 1'],
  ['Full house', 'Qc Qd Qh 7s 7d', '3 to 1'], ['Flush', '2s 6s 9s Js As', '2 to 1'], ['Straight', '4d 5c 6h 7s 8d', '1 to 1'],
  ['Three of a kind', '8c 8d 8h Ks 3d', '1 to 1'], ['Two pair', 'Jc Jd 4h 4s Ad', '1 to 1'], ['One pair', 'Ac Ad 9h 6s 2d', '1 to 1'], ['High card', 'Ks Jd 8h 5c 2d', '1 to 1'],
]

export function Poker() {
  const learn = useLearn()
  const wallet = useWallet(), pace = usePace()
  const [phase, setPhase] = useState<Phase>('bet')
  const [ante, setAnte] = useState(0)
  const [cards, setCards] = useState<number[]>([]) // two for you, two for the dealer, then the board
  const [open, setOpen] = useState(0) // board cards face up
  const [advice, setAdvice] = useState<Advice>()
  const [name, setName] = useState<string>()
  const [show, setShow] = useState<Showdown>()
  const [folded, setFolded] = useState(false)
  const coach = usePrefs().coach
  const [slip, setSlip] = useState<string>()
  const [score, setScore] = useState({ right: 0, total: 0 })
  const [error, setError] = useState('')
  const hole = cards.slice(0, 2), dealer = cards.slice(2, 4), board = cards.slice(4)

  const session = useRef(wallet)
  useEffect(() => {
    const before = session.current
    session.current = wallet
    if (wallet !== before && wallet.rounds === 0) { setPhase('bet'); setAnte(0); setCards([]); setOpen(0); setSlip(undefined) }
  }, [wallet])

  useEffect(() => {
    setAdvice(undefined)
    if (phase !== 'decide') return
    const stop = new AbortController()
    api<Advice>('/game', 'POST', { ask: 'holdem', hole, flop: board.slice(0, 3) }, stop.signal).then(a => { setAdvice(a); setName(a.hand); setError('') }, e => !stop.signal.aborted && setError(message(e)))
    return () => stop.abort()
  }, [phase, cards])

  const deal = (ante: number) => {
    if (!ante || ante * 3 > wallet.balance) return
    setAnte(ante)
    setCards(shuffle(1).slice(0, 9)); setOpen(3); setShow(undefined); setFolded(false); setSlip(undefined); setPhase('decide')
  }
  const decide = (call: boolean) => {
    if (advice) {
      const right = advice.call === call
      setScore(s => ({ right: s.right + (right ? 1 : 0), total: s.total + 1 }))
      setSlip(right ? undefined : `${advice.call ? 'Calling' : 'Folding'} was better. ${advice.why}`)
    }
    if (!call) { settle('poker', -ante); setFolded(true); setOpen(5); setPhase('done'); return }
    setPhase('reveal')
    const result = api<Showdown>('/game', 'POST', { ask: 'holdemshowdown', hole, board, dealer })
    pace(() => { setOpen(4); pace(() => { setOpen(5); pace(() => {
      result.then(r => { settle('poker', r.net * ante); setShow(r); setPhase('done') }, e => { setError(message(e)); setPhase('bet') })
    }, 700) }, 700) }, 500)
  }
  const change = () => { setPhase('bet'); setCards([]); setOpen(0); setAnte(0) }
  const same = Math.min(ante, Math.floor(wallet.balance / 3)) // The call needs twice the ante on top.
  const net = folded ? -ante : (show?.net ?? 0) * ante

  return (
    <>
      <header className={learn ? 'band hero slim' : 'band hero'}>
        <Head title="Poker" home="/poker">{!learn && <CoachSwitch />}</Head>
        {!learn && <>
        {error && <p className="mt-3 rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
        <div className="game">
          <div className="baize wine">
            <div className="row"><p>Dealer {show && <b>{show.dealer}{!show.plays && ', does not play'}</b>}</p>
              <div className="hand">{[0, 1].map(i => <Card key={i} card={phase === 'done' ? dealer[i] : undefined} glow={!!show && show.net < 0} />)}</div></div>
            <div className="board" aria-label="Shared cards">{[0, 1, 2, 3, 4].map(i => (i < open ? <Card key={i + 'up'} card={board[i]} /> : cards.length ? <Card key={i} /> : <div key={i} className="card slot" />))}</div>
            <div className="row">
              {cards.length ? <div className="mine"><div className="hand">{hole.map((x, i) => <Card key={i} card={x} glow={!!show && show.net > 0} />)}</div>
                <p><b>{show?.player ?? name ?? 'Your hand'}</b>{folded ? ', folded' : ` for ${money(phase === 'decide' ? ante : ante * 3)}`}</p></div>
                : <div className="stake"><b>{ante ? money(ante) : 'Place your ante'}</b>{ante ? 'is your ante' : 'Tap the chips below'}</div>}
            </div>
          </div>
          <div className="grid content-start gap-3">
            {wallet.balance < 3 && (phase === 'bet' || phase === 'done') ? <Broke />
            : phase === 'decide' && !advice ? <Coach><h2>Counting every way it can end</h2><p>About a million deals are still possible.</p></Coach>
            : phase === 'decide' && coach ? (
              <Coach>
                <h2>{advice!.call ? 'Call' : 'Fold'}</h2><p>{advice!.why}</p>
                <Meter name="You win" share={advice!.win} best note={`tie ${pct(advice!.tie)}`} />
                <Meter name="Dealer plays" share={advice!.dealerPlays} note="pair of 4s or better" />
                <p className="fine">On average, calling {advice!.callEv < 0 ? 'costs' : 'makes'} {money(Math.round(Math.abs(advice!.callEv) * ante * 100) / 100)} and folding costs {money(ante)}.</p>
              </Coach>
            ) : phase === 'decide' ? <Coach><h2>Call or fold?</h2><p>You have {advice!.hand.toLowerCase()} with two cards to come.</p></Coach>
            : phase === 'reveal' ? <Coach><h2>Two more cards</h2><p>{slip ?? 'The best five cards out of seven make each hand.'}</p></Coach>
            : phase === 'done' ? <Coach tone={net > 0 ? 'good' : undefined}><h2>{folded ? `You folded and lost ${money(ante)}` : net > 0 ? `You won ${money(net)}` : net < 0 ? `You lost ${money(net)}` : 'Your bets come back'}</h2><p>{show?.why} {slip ?? (folded && 'Giving up the ante was the cheaper choice that time.')}</p></Coach>
            : <Coach><h2>Beat the dealer's five cards</h2><p>Bet an ante to see your two cards and the first three shared cards. Then call for twice your ante, or fold and lose it.</p></Coach>}
            {score.total > 0 && <p className="text-soft"><b className="text-[21px] text-white">{score.right} of {score.total}</b> best choices so far</p>}
          </div>
        </div>
        {(wallet.balance >= 3 || phase === 'decide' || phase === 'reveal') && (
          <div className="dock">
            {phase === 'bet' ? <>
              <Chips onPick={n => setAnte(ante + n)} off={n => (ante + n) * 3 > wallet.balance} />
              <button data-key="c" disabled={!ante} onClick={() => setAnte(0)}>Clear</button>
              <button className="go spin" disabled={!ante} data-key="space" onClick={() => deal(ante)}>Deal{ante ? ` for ${money(ante)}` : ''}</button>
            </> : phase === 'done' ? <>
              <button data-key="c" onClick={change}>Change ante</button><button className="go spin" data-key="space" disabled={!same} onClick={() => deal(same)}>{same ? `Deal again for ${money(same)}` : 'Deal again'}</button>
            </> : <>
              <button data-key="f" className={`move ${coach && advice && !advice.call ? 'go' : ''}`} disabled={phase !== 'decide' || !advice} onClick={() => decide(false)}>Fold{coach && <small>lose {money(ante)}</small>}</button>
              <button data-key="a" className={`move ${!coach || !advice || advice.call ? 'go' : ''}`} disabled={phase !== 'decide' || !advice} onClick={() => decide(true)}>Call {money(ante * 2)}{coach && <small>{phase === 'decide' && advice ? `wins ${pct(advice.win)}` : '\u00a0'}</small>}</button>
            </>}
          </div>
        )}
        {phase === 'bet' && wallet.balance >= 3 && <p className="mt-2 text-[15px] text-soft">Keep enough for the call: your ante can be up to a third of your wallet.</p>}
        </>}
      </header>
      {learn && <>
      <section className="band white">
        <h2>Which hand beats which</h2>
        <p className="mt-3 text-lg text-soft">Strongest first, with what your ante pays when you win. The call bet always pays 1 to 1.</p>
        <div className="ladder">{LADDER.map(([name, hand, pays]) => <div key={name}><b>{name}</b><div className="hand">{c(hand).map(x => <Card key={x} card={x} small />)}</div><span>{pays}</span></div>)}</div>
      </section>
      <section className="band yellow">
        <h2>How to play it well</h2>
        <div className="mt-6 grid gap-7 md:grid-cols-3">
          <div><h3>Call most hands</h3><p className="mt-2">Folding always costs your whole ante. Any pair, any draw to a flush or straight, and most hands with an ace or king are worth a call.</p></div>
          <div><h3>Fold real junk</h3><p className="mt-2">Two low cards that miss the first three cards completely are the ones to give up, above all when those cards are high.</p></div>
          <div><h3>The dealer can sit out</h3><p className="mt-2">Without a pair of 4s or better, the dealer doesn't play. Your ante wins and your call comes back, even with a weak hand.</p></div>
        </div>
        <p className="mt-7 text-soft">This is Casino Hold'em, the version of Texas Hold'em you play against the house. With perfect choices the house keeps about 2.2% of your antes.</p>
      </section>
      </>}
    </>
  )
}
