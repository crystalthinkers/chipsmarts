import { useEffect, useRef, useState } from 'react'
import { api, message, pct } from './api'
import { BetSize, bigSeed, Card, cardName, Coach, CoachSwitch, Launch, Meter, RunCard, shuffle, tally, usePace } from './cards'
import { Head, useLearn } from './Head'
import { usePrefs } from './prefs'
import { Broke, getWallet, money, settle, settleMany, useWallet } from './wallet'

type Hold = { keep: boolean[]; back: number; win: number }
type Advice = { hand: string; kind: number; holds: Hold[]; why: string; chances: number[] }
type Finish = { hand: string; kind: number; pays: number }
type Table = { names: string[]; pays: number[]; chances: number[]; back: number }
type Run = ReturnType<typeof tally> & { kinds: number[]; asked: number }
type Phase = 'bet' | 'hold' | 'done'

const NONE = [false, false, false, false, false]
const EXAMPLES = ['Kc 9d 7h 4s 2c', 'Jc Jd 9h 6s 2d', '9c 9d 4h 4s Ad', '8c 8d 8h Ks 3d', '4d 5c 6h 7s 8d', '2s 6s 9s Js As', 'Qc Qd Qh 7s 7d', '9c 9d 9h 9s Kd', '5c 6c 7c 8c 9c', 'Th Jh Qh Kh Ah']
  .map(h => h.split(' ').map(t => '23456789TJQKA'.indexOf(t[0]) + 13 * 'cdhs'.indexOf(t[1])))
const short = (c: number) => ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'][c % 13] + '♣♦♥♠'[Math.floor(c / 13)] + '\uFE0E'
const same = (a: boolean[], b: boolean[]) => a.every((x, i) => x === b[i])
const ask = <T,>(body: object, signal?: AbortSignal) => api<T>('/game', 'POST', body, signal)

export function VideoPoker() {
  const learn = useLearn()
  const wallet = useWallet(), pace = usePace()
  const [phase, setPhase] = useState<Phase>('bet')
  const [bet, setBet] = useState(1)
  const [times, setTimes] = useState(1)
  const [cards, setCards] = useState<number[]>([]) // the five dealt, then the five waiting
  const [keep, setKeep] = useState(NONE)
  const [advice, setAdvice] = useState<Advice>()
  const [end, setEnd] = useState<Finish>()
  const [slip, setSlip] = useState<string>()
  const [score, setScore] = useState({ right: 0, total: 0 })
  const coach = usePrefs().coach
  const [low, setLow] = useState(false) // the 8/5 machine
  const [table, setTable] = useState<Table>()
  const [run, setRun] = useState<Run>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const hand = cards.slice(0, 5).map((c, i) => (phase === 'done' && !keep[i] ? cards[5 + i] : c))
  const best = advice?.holds[0], yours = advice?.holds.find(h => same(h.keep, keep))
  const text = (h: Hold) => (h.keep.every(k => k) ? 'all five' : h.keep.some(k => k) ? hand.filter((_, i) => h.keep[i]).map(short).join(' ') : 'none')

  useEffect(() => { ask<Table>({ ask: 'videotable', short: low }).then(setTable, e => setError(message(e))) }, [low])
  const session = useRef(wallet)
  useEffect(() => {
    const before = session.current
    session.current = wallet
    if (wallet !== before && wallet.rounds === 0) { setPhase('bet'); setCards([]); setRun(undefined); setSlip(undefined) }
    if (bet > wallet.balance && phase !== 'hold') setBet(1)
  }, [wallet])
  useEffect(() => {
    setAdvice(undefined)
    if (phase !== 'hold') return
    const stop = new AbortController()
    ask<Advice>({ ask: 'videoadvice', cards: cards.slice(0, 5), short: low }, stop.signal).then(a => { setAdvice(a); setError('') }, e => !stop.signal.aborted && setError(message(e)))
    return () => stop.abort()
  }, [phase === 'hold', cards])

  const deal = async () => {
    if (busy || bet > wallet.balance) return
    setRun(undefined); setSlip(undefined); setEnd(undefined)
    if (times === 1) { setCards(shuffle(1).slice(0, 10)); setKeep(NONE); setPhase('hold'); return }
    setBusy(true); setCards([]); setPhase('bet')
    try {
      const hands = await ask<{ kind: number; pays: number }[]>({ ask: 'videorun', seed: bigSeed(), count: times, short: low })
      pace(() => {
        const t = tally(hands.map(h => h.pays), bet, getWallet().balance)
        settleMany('video poker', t.nets)
        setRun({ ...t, asked: times, kinds: hands.slice(0, t.nets.length).map(h => h.kind) }); setBusy(false)
      }, 500)
    } catch (e) { setError(message(e)); setBusy(false) }
  }
  const draw = async () => {
    if (!advice || busy) return
    setBusy(true)
    try {
      const final = cards.slice(0, 5).map((c, i) => (keep[i] ? c : cards[5 + i]))
      const r = await ask<Finish>({ ask: 'videofinish', cards: final, short: low })
      const right = best!.back - yours!.back < 1e-9
      setScore(s => ({ right: s.right + (right ? 1 : 0), total: s.total + 1 }))
      setSlip(right ? undefined : `Keeping ${text(best!)} was better: ${money(cent(best!.back * bet))} back on average instead of ${money(cent(yours!.back * bet))}.`)
      setEnd(r); setPhase('done'); settle('video poker', (r.pays - 1) * bet)
    } catch (e) { setError(message(e)) }
    setBusy(false)
  }
  const cent = (n: number) => Math.round(n * 100) / 100
  const net = end ? (end.pays - 1) * bet : 0
  const swaps = keep.filter(k => !k).length
  const hits = run ? table?.names.map((n, k) => [n, run.kinds.filter(x => x === k).length] as const).filter(([, n], k) => k > 2 && n > 0).reverse() : []

  return (
    <>
      <header className={learn ? 'band hero slim' : 'band hero'}>
        <Head title="Video poker" home="/video-poker">{!learn && <CoachSwitch />}</Head>
        {!learn && <>
        {error && <p className="mt-3 rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
        <div className="game">
          <div className="baize plum">
            <div className="pays" aria-label={`What each hand pays for ${money(bet)}`}>
              {table && table.names.map((n, k) => ({ n, k })).slice(1).reverse().map(({ n, k }) => <div key={n} className={(phase === 'done' && end?.kind === k) || (phase === 'hold' && advice?.kind === k) ? 'on' : ''}><span>{n}</span><b>{money(table.pays[k] * bet)}</b></div>)}
            </div>
            <div className="holds">
              {[0, 1, 2, 3, 4].map(i => {
                const c = hand[i]
                if (phase !== 'hold') return <div key={i}><Card key={c === undefined ? 'd' : c} card={c} glow={phase === 'done' && !!end?.pays} /><small>{phase === 'done' && keep[i] ? 'Held' : '\u00a0'}</small></div>
                return (
                  <button key={i} type="button" data-key={i + 1} aria-pressed={keep[i]} aria-label={`${keep[i] ? 'Swap' : 'Hold'} the ${cardName(c)}`} className={coach && best?.keep[i] ? 'tipped' : ''} onClick={() => setKeep(keep.map((k, j) => (j === i ? !k : k)))}>
                    <Card key={c} card={c} /><small>{keep[i] ? 'Held' : 'Tap to hold'}</small>
                  </button>
                )
              })}
            </div>
          </div>
          <div className="grid content-start gap-3">
            {run ? (
              <RunCard title={`${run.nets.length} hands: ${run.net > 0 ? `up ${money(run.net)}` : run.net < 0 ? `down ${money(run.net)}` : 'level'}`} points={run.points}
                stats={[[`${run.kinds.filter(k => k > 0).length} of ${run.nets.length}`, 'hands paid'], [money(run.high), 'highest'], [money(run.low), 'lowest'], [money(bet * run.nets.length), 'bet in total']]}
                note={`${hits?.length ? hits.map(([n, x]) => `${n}: ${x}`).join('. ') + '. ' : ''}The coach kept the best cards every time.${run.nets.length < run.asked ? ' The wallet ran out before the end.' : ''}`}>
                {wallet.balance >= 1 ? <button className="go" onClick={() => setRun(undefined)}>Keep playing</button> : <Broke />}
              </RunCard>
            ) : wallet.balance < 1 && phase !== 'hold' ? <Broke />
            : phase === 'hold' && !advice ? <Coach><h2>Pricing all 32 choices</h2><p>Every possible draw is being counted.</p></Coach>
            : phase === 'hold' && coach ? (
              <Coach>
                <h2>{best!.keep.every(k => k) ? 'Keep all five' : best!.keep.some(k => k) ? `Keep ${text(best!)}` : 'Swap all five'}</h2><p>{advice!.why}</p>
                <Meter name="Best" share={best!.win} best note={`gives back ${money(cent(best!.back * bet))} on average`} />
                <Meter name="Yours" share={yours!.win} best={yours === best} note={`gives back ${money(cent(yours!.back * bet))} on average`} />
                <p className="fine">The bars show the chance of a paying hand. The best choice is the one that gives back most.</p>
              </Coach>
            ) : phase === 'hold' ? <Coach><h2>What will you keep?</h2><p>{advice!.kind ? `You have ${advice!.hand.toLowerCase()}.` : 'Nothing pays yet.'} Tap the cards to hold, then draw.</p></Coach>
            : phase === 'done' ? <Coach tone={net > 0 ? 'good' : undefined}><h2>{end!.kind ? end!.hand : 'No win'}</h2><p>{net > 0 ? `You won ${money(net)}.` : net < 0 ? `You lost ${money(net)}.` : 'Your bet comes back.'} {slip ?? 'You kept the best cards.'}</p></Coach>
            : <Coach><h2>Make a pair of jacks or better</h2><p>You get five cards. Hold the ones you like, swap the rest once, and the final hand sets your prize. There's no dealer to beat.</p></Coach>}
            {score.total > 0 && !run && <p className="text-soft"><b className="text-[21px] text-white">{score.right} of {score.total}</b> best choices so far</p>}
          </div>
        </div>
        {wallet.balance >= 1 || phase === 'hold' ? (
          <div className="dock">
            {phase === 'hold' ? <>
              {coach && <button className="move" data-key="b" disabled={!advice || same(keep, best!.keep)} onClick={() => setKeep(best!.keep)}>Hold the best</button>}
              <button className="go spin" data-key="space" disabled={!advice || busy} onClick={draw}>{swaps ? `Draw ${swaps}` : 'Keep all five'}</button>
            </> : <>
              <BetSize bet={bet} setBet={b => { setBet(b); if (phase === 'done') { setPhase('bet'); setCards([]) } }} off={busy} />
              <Launch times={times} setTimes={setTimes} label={busy ? 'Playing' : times > 1 ? 'Play' : phase === 'done' ? 'Deal again' : 'Deal'} many="How many hands" busy={busy} off={bet > wallet.balance} onGo={deal} />
            </>}
          </div>
        ) : null}
        {phase !== 'hold' && wallet.balance >= 1 && <p className="mt-2 text-[15px] text-soft">Choose ×10 or more and the coach plays every hand for you.</p>}
        </>}
      </header>
      {learn && <>
      <section className="band white">
        <h2>The pay table decides the price</h2>
        <p className="mt-3 text-lg text-soft">Two machines can look identical and cost very different amounts. Check what one bet pays for a full house and a flush.</p>
        <div className="choice mt-5"><button aria-pressed={!low} disabled={phase === 'hold'} onClick={() => { setLow(false) }}>Pays 9 and 6</button><button aria-pressed={low} disabled={phase === 'hold'} onClick={() => { setLow(true) }}>Pays 8 and 5</button></div>
        {table && <>
          <p className="mt-5 text-lg">With perfect play this machine keeps <b>{pct(1 - table.back, 2)}</b> of your bets.</p>
          <div className="ladder odds">{table.names.map((n, k) => ({ n, k })).slice(1).reverse().map(({ n, k }) => <div key={n}><b>{n}</b><div className="hand">{EXAMPLES[k].map(x => <Card key={x} card={x} small />)}</div><span><b>pays {table.pays[k]}</b><br />1 in {oneIn(table.chances[k])}</span></div>)}</div>
          <p className="mt-4 text-[15px] text-soft">Pays are for each $1 bet and include the $1 itself, so a pair of jacks only returns your bet. The 800 for a royal flush usually needs the largest bet on a real machine.</p>
        </>}
      </section>
      <section className="band yellow">
        <h2>Three habits that save the most</h2>
        <div className="mt-6 grid gap-7 md:grid-cols-3">
          <div><h3>Keep any pair</h3><p className="mt-2">A low pair beats one or two high cards. Give it up only for a hand one card from a flush, for 10, J, Q, K, or for a real shot at a straight or royal flush.</p></div>
          <div><h3>Never keep a kicker</h3><p className="mt-2">Holding an ace beside a pair feels natural, but it takes away one of your three chances to improve.</p></div>
          <div><h3>Chase only the good draws</h3><p className="mt-2">Four cards to a flush are worth it. Four to a straight with a gap in the middle usually aren't, unless at least three are high cards.</p></div>
        </div>
      </section>
      </>}
    </>
  )
}
const oneIn = (p: number) => { const n = 1 / p; return n < 10 ? n.toFixed(1) : Math.round(n).toLocaleString('en-US') }
