import { useEffect, useRef, useState } from 'react'
import { api, message, pct } from './api'
import { BetSize, bigSeed, Coach, Launch, Meter, RunCard, tally, usePace } from './cards'
import { Head, useLearn } from './Head'
import { reelSound } from './sound'
import { Broke, getWallet, money, settle, settleMany, useWallet } from './wallet'

type Prize = { name: string; pays: number; chance: number; back: number }
type Odds = { symbols: { name: string; pays: number[] }[]; wheel: number[]; jackpots: Prize[]; harbour: number; beam: number; fromLines: number; fromCoins: number; back: number; hits: number; short: number }
type Placed = { cell: number; pays: number }
type Spin = { cells: number[]; wins: { cells: number[]; symbol: number; pays: number }[]; harbour: { rounds: Placed[][]; grand: boolean } | null; wheel: number | null; pays: number; jackpots: number[] }
type Chase = { spins: number; found: boolean; back: number; jackpots: number[] }
type Run = ReturnType<typeof tally> & { asked: number; paid: number; jackpots: number[] }
type Phase = 'idle' | 'reels' | 'harbour' | 'wheel' | 'done'

const COIN = 6
const TIER: Record<number, string> = { 100: 'Mini', 300: 'Minor', 2500: 'Major' }
const NAMES = ['Mini', 'Minor', 'Major', 'Grand']
const START = [5, 3, 0, 4, 2, 7, 4, 6, 1, 5, 3, 2, 4, 5, 3]
const ART = [
  <><path d="M7 33h34l-5 9H12z" fill="#7a3b1e" /><path d="M23 5v26H9z" fill="#fff" stroke="#1a2bb0" strokeWidth="1.500" /><path d="M26 10v21h13z" fill="#ff4461" /><path d="M24.500 4v29" stroke="#4a2413" strokeWidth="2.500" /></>,
  <g fill="none" stroke="#1a2bb0" strokeWidth="4.500" strokeLinecap="round" strokeLinejoin="round"><circle cx="24" cy="10" r="4.500" /><path d="M24 15v26M15 21h18M8 29c1 8 8 12 16 12s15-4 16-12" /></g>,
  <><path d="M24 6c-9 0-12 7-12 15 0 7-2 10-5 13h34c-3-3-5-6-5-13 0-8-3-15-12-15z" fill="#ffc93c" stroke="#b57a00" strokeWidth="2" /><circle cx="24" cy="38" r="4.500" fill="#b57a00" /><path d="M18 14c-1.500 3-2 6-2 10" stroke="#fff" strokeWidth="2.500" fill="none" strokeLinecap="round" /></>,
  <><g fill="none" stroke="#c41531" strokeWidth="3.500" strokeLinecap="round"><path d="M12 30l-7 4M13 35l-5 6M36 30l7 4M35 35l5 6M14 22l-5-8M34 22l5-8" /></g><ellipse cx="24" cy="29" rx="14" ry="10" fill="#ff5a3c" /><path d="M9 14a6 6 0 1 1 5-8l-5 3zM39 14a6 6 0 1 0-5-8l5 3z" fill="#ff5a3c" /><circle cx="19" cy="25" r="2.300" fill="#10143a" /><circle cx="29" cy="25" r="2.300" fill="#10143a" /></>,
  <><path d="M24 41C10 34 6 24 9 16c3-7 9-9 15-9s12 2 15 9c3 8-1 18-15 25z" fill="#ff9fc0" stroke="#c94f7f" strokeWidth="2" /><path d="M24 40V9M24 40L14 12M24 40l10-28M24 40L9 20M24 40l15-20" stroke="#c94f7f" strokeWidth="1.800" /></>,
  <><path d="M6 24c6-11 20-13 29-2l8-7c-1 6-1 12 0 18l-8-7C26 37 12 35 6 24z" fill="#22a7c9" stroke="#0d6f8a" strokeWidth="1.800" strokeLinejoin="round" /><circle cx="14" cy="22" r="2.300" fill="#10143a" /><path d="M21 17c3 4 3 10 0 14" stroke="#0d6f8a" strokeWidth="2" fill="none" /></>,
  <><circle cx="24" cy="24" r="18" fill="#ffc93c" stroke="#b57a00" strokeWidth="2.500" /><circle cx="24" cy="24" r="12.500" fill="none" stroke="#b57a00" strokeWidth="1.800" strokeDasharray="3 3" /><path d="M16 26c3-3 5-3 8 0s5 3 8 0M16 20c3-3 5-3 8 0s5 3 8 0" stroke="#8a5a00" strokeWidth="2.500" fill="none" strokeLinecap="round" /></>,
  <><path d="M31 11l14-6v14zM17 11L3 5v14z" fill="#ffc93c" /><path d="M18 18h12l3 24H15z" fill="#fff" stroke="#1a2bb0" strokeWidth="1.500" /><path d="M17 25h14l.8 6H16.200zM15.700 36h16.600l.7 6H15z" fill="#ff4461" /><path d="M18 8h12v10H18z" fill="#1a2bb0" /><path d="M16 8l8-6 8 6z" fill="#c41531" /><circle cx="24" cy="13" r="3" fill="#ffc93c" /></>,
]
const Icon = ({ s }: { s: number }) => <svg viewBox="0 0 48 48" aria-hidden="true">{ART[s]}</svg>
const oneIn = (p: number) => `1 in ${Math.round(1 / p).toLocaleString('en-US')}`
const ask = <T,>(body: object) => api<T>('/game', 'POST', body)
const cent = (n: number) => Math.round(n * 100) / 100

/** Twenty-four equal slices. The winning one stops under the pointer. */
function Beam({ slices, slice, stopped, bet }: { slices: number[]; slice: number; stopped: boolean; bet: number }) {
  const [turn, setTurn] = useState(0)
  useEffect(() => { const t = setTimeout(() => setTurn(360 * 4 - slice * 15), 60); return () => clearTimeout(t) }, [])
  const at = (deg: number, r: number) => `${(100 + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(100 - r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`
  return (
    <svg className="beam" viewBox="0 0 200 206" role="img" aria-label={stopped ? `The wheel stopped on ${TIER[slices[slice]] ?? money((slices[slice] / 10) * bet)}` : 'The wheel is turning'}>
      <g className="turning" style={{ transform: `rotate(${turn}deg)` }}>
        {slices.map((v, i) => (
          <g key={i}>
            <path d={`M100 100L${at(i * 15 - 7.5, 96)}A96 96 0 0 1 ${at(i * 15 + 7.5, 96)}z`} fill={v === 2500 ? '#d81e3a' : v === 300 ? '#ffc93c' : v === 100 ? '#0f8a5a' : i % 2 ? '#2438d6' : '#3f55ec'} stroke="#fff" strokeWidth="1" />
            <text transform={`rotate(${i * 15} 100 100) translate(100 34) rotate(-90)`} textAnchor="middle" dominantBaseline="central" fontSize="11" fontWeight="800" fill={v === 300 ? '#10143a' : '#fff'}>{TIER[v] ?? `${v / 10}×`}</text>
          </g>
        ))}
        <circle cx="100" cy="100" r="26" fill="#10143a" stroke="#ffc93c" strokeWidth="4" />
      </g>
      <path d="M90 0h20l-10 17z" fill="#ffc93c" stroke="#10143a" strokeWidth="1.500" />
    </svg>
  )
}

export function Slots() {
  const learn = useLearn()
  const wallet = useWallet(), pace = usePace()
  const [odds, setOdds] = useState<Odds>()
  const [bet, setBet] = useState(1)
  const [times, setTimes] = useState(1)
  const [phase, setPhase] = useState<Phase>('idle')
  const [spin, setSpin] = useState<Spin>()
  const [grid, setGrid] = useState(START)
  const [stopped, setStopped] = useState(5) // reels standing still, from the left
  const [round, setRound] = useState(0)
  const [landed, setLanded] = useState(false) // the wheel has stopped
  const [run, setRun] = useState<Run>()
  const [busy, setBusy] = useState(false)
  const [chase, setChase] = useState<Chase | 'going'>()
  const [error, setError] = useState('')

  useEffect(() => { ask<Odds>({ ask: 'slotodds' }).then(setOdds, e => setError(message(e))) }, [])
  const session = useRef(wallet)
  useEffect(() => {
    const before = session.current
    session.current = wallet
    if (wallet !== before && wallet.rounds === 0 && !busy) { setPhase('idle'); setSpin(undefined); setRun(undefined) }
    if (bet > wallet.balance && !busy) setBet(1)
  }, [wallet])

  const go = async () => {
    if (busy || bet > wallet.balance) return
    setBusy(true); setRun(undefined); setSpin(undefined); setPhase('reels'); setStopped(0); setRound(0); setLanded(false)
    try {
      if (times > 1) {
        const all = await ask<{ pays: number; jackpots: number[] }[]>({ ask: 'slotrun', seed: bigSeed(), spins: times })
        pace(() => {
          const t = tally(all.map(s => s.pays / 10), bet, getWallet().balance), played = all.slice(0, t.nets.length)
          settleMany('slots', t.nets)
          setRun({ ...t, asked: times, paid: played.filter(s => s.pays > 0).length, jackpots: [0, 1, 2, 3].map(i => played.reduce((a, s) => a + s.jackpots[i], 0)) })
          setStopped(5); setPhase('idle'); setBusy(false)
        }, 1300)
        return
      }
      const s = await ask<Spin>({ ask: 'slotspin', seed: bigSeed() })
      setSpin(s); setGrid(s.cells)
      const finish = () => { settle('slots', cent((s.pays / 10 - 1) * bet)); setPhase('done'); setBusy(false) }
      const wheel = () => {
        if (s.wheel === null) return finish()
        setPhase('wheel')
        pace(() => { setLanded(true); pace(finish, 1300) }, 3700)
      }
      const harbour = () => {
        if (!s.harbour) return wheel()
        setPhase('harbour')
        const last = s.harbour.rounds.length - 1
        const step = (n: number) => pace(() => { setRound(n); if (n < last) step(n + 1); else pace(wheel, 1500) }, 850)
        pace(() => step(1), 500)
      }
      const stop = (n: number) => pace(() => { reelSound(); setStopped(n); if (n < 5) stop(n + 1); else pace(harbour, s.harbour || s.wheel !== null || s.wins.length ? 750 : 60) }, n === 1 ? 650 : 190)
      stop(1)
    } catch (e) { setError(message(e)); setBusy(false); setPhase('idle'); setStopped(5) }
  }
  const play = async () => {
    setChase('going')
    try { setChase(await ask<Chase>({ ask: 'slotchase', seed: bigSeed() })) } catch (e) { setChase(undefined); setError(message(e)) }
  }

  const inHarbour = !!spin?.harbour && (phase === 'harbour' || phase === 'done')
  const placed = new Map(inHarbour ? spin!.harbour!.rounds.slice(0, round + 1).flat().map(c => [c.cell, c.pays]) : [])
  const winners = new Set(!inHarbour && stopped === 5 ? spin?.wins.flatMap(w => w.cells) : [])
  // Extra spins left after each round: a new coin sets the count back to three.
  const left = inHarbour ? spin!.harbour!.rounds.slice(1, round + 1).reduce((n, r) => (r.length ? 3 : n - 1), 3) : 0
  const paid = spin ? (spin.pays / 10) * bet : 0, net = cent(paid - bet)
  const jackpot = spin ? NAMES.filter((_, i) => spin.jackpots[i]).pop() : undefined
  const parts = odds ? [
    ['Lines', odds.fromLines], ['Coins', odds.fromCoins], ['Jackpots', odds.jackpots.reduce((a, j) => a + j.back, 0)], ['The house', 1 - odds.back],
  ] as const : []

  return (
    <>
      <header className={learn ? 'band hero slim' : 'band hero'}>
        <Head title="Slots" home="/slots" />
        {!learn && <>
        {error && <p className="mt-3 rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
        <div className="game">
          <div className="cabinet">
            <div className="prizes">{odds?.jackpots.map(j => {
              const i = NAMES.indexOf(j.name), hit = phase === 'done' && !!spin?.jackpots[i]
              return <div key={j.name} className={`t-${j.name.toLowerCase()} ${hit ? 'lit' : ''}`}><span>{j.name}</span><b>{money(j.pays * bet)}</b><small>{oneIn(j.chance)}</small></div>
            })}</div>
            {phase === 'wheel' && odds ? <div className="screen turn"><Beam slices={odds.wheel} slice={spin!.wheel!} stopped={landed} bet={bet} /></div> : (
              <div className={`screen ${inHarbour ? 'sea' : ''}`}>
                {[0, 1, 2, 3, 4].map(reel => (
                  <div key={reel} className="reel">
                    {stopped <= reel ? <div className="strip" aria-hidden="true">{[...Array(2)].flatMap((_, k) => [5, 3, 6, 4, 1, 2].map((_, i, a) => <div key={k + '-' + i} className="tile"><Icon s={a[(i + reel * 2) % 6]} /></div>))}</div>
                    : [0, 1, 2].map(row => {
                      const cell = row * 5 + reel, s = grid[cell], coin = placed.get(cell)
                      if (inHarbour) return <div key={row} className={`tile ${coin === undefined ? 'open' : 'coin'} ${TIER[coin ?? 0] ? 't-' + TIER[coin!].toLowerCase() : ''}`} role="img" aria-label={coin === undefined ? 'Open water' : `${TIER[coin] ?? money((coin / 10) * bet)} coin`}>{coin !== undefined && <><Icon s={COIN} /><b>{TIER[coin] ?? money((coin / 10) * bet)}</b></>}</div>
                      return <div key={row} className={`tile ${winners.has(cell) ? 'win' : winners.size && phase === 'done' ? 'dim' : ''}`} role="img" aria-label={odds?.symbols[s].name}><Icon s={s} /></div>
                    })}
                  </div>
                ))}
              </div>
            )}
            <p className="ticker" aria-live="polite">
              {phase === 'harbour' ? <><b>{placed.size} of 15</b> spaces filled. {placed.size === 15 ? 'The harbour is full!' : `${left} ${left === 1 ? 'spin' : 'spins'} left.`}</>
              : phase === 'wheel' ? (landed ? <><b>{TIER[odds!.wheel[spin!.wheel!]] ?? money((odds!.wheel[spin!.wheel!] / 10) * bet)}</b> from the lighthouse wheel</> : 'Three lighthouses light the wheel')
              : phase === 'reels' ? 'Good luck' : phase === 'done' ? (paid ? <>Paid <b>{money(paid)}</b> on a {money(bet)} bet</> : 'Nothing this time') : '10 lines, paid from the left'}
            </p>
          </div>
          <div className="grid content-start gap-3">
            {run ? (
              <RunCard title={`${run.nets.length} spins: ${run.net > 0 ? `up ${money(run.net)}` : run.net < 0 ? `down ${money(run.net)}` : 'level'}`} points={run.points}
                stats={[[`${run.paid} of ${run.nets.length}`, 'spins paid'], [money(run.high), 'highest'], [money(run.low), 'lowest'], [money(bet * run.nets.length), 'bet in total']]}
                note={`${run.jackpots.some(Boolean) ? 'Jackpots: ' + NAMES.map((n, i) => run.jackpots[i] && `${run.jackpots[i]} ${n}`).filter(Boolean).join(', ') + '.' : 'No jackpots this time.'}${run.nets.length < run.asked ? ' The wallet ran out before the end.' : ''}`}>
                {wallet.balance >= 1 ? <button className="go" onClick={() => setRun(undefined)}>Keep playing</button> : <Broke />}
              </RunCard>
            ) : wallet.balance < 1 && !busy ? <Broke />
            : phase === 'harbour' || phase === 'wheel' ? <Coach><h2>{phase === 'harbour' ? 'Harbour bonus' : 'Lighthouse wheel'}</h2><p>{phase === 'harbour' ? 'Coins stay where they land, and each new one resets the count to three spins. Fill all 15 spaces for the Grand.' : 'All 24 slices are the same size and equally likely. Some real machines weight theirs, so big slices can come up less than they look.'}</p></Coach>
            : phase === 'done' ? (
              <Coach tone={net > 0 ? 'good' : undefined}>
                <h2>{jackpot ? `You hit the ${jackpot}!` : net > 0 ? `You won ${money(net)}` : net < 0 ? `You lost ${money(net)}` : 'Your bet comes back'}</h2>
                <p>{paid > 0 && net < 0 ? `It paid ${money(paid)}, but the spin cost ${money(bet)}. Real machines often celebrate this as a win.` : jackpot ? `The spin paid ${money(paid)} in total.` : net > 0 ? `The spin paid ${money(paid)} for a ${money(bet)} bet.` : 'The next spin has exactly the same odds. A machine is never due.'}</p>
              </Coach>
            ) : <Coach><h2>Where each $1 goes</h2>{parts.map(([n, s], i) => <Meter key={n} name={n} share={s} best={i === 3} note={i === 3 ? 'kept on average' : i === 2 ? 'mostly from very rare wins' : 'paid back on average'} />)}</Coach>}
          </div>
        </div>
        {(wallet.balance >= 1 || busy) && <div className="dock"><BetSize bet={bet} setBet={setBet} off={busy} /><Launch times={times} setTimes={setTimes} label={busy ? 'Spinning' : 'Spin'} many="How many spins" busy={busy} off={bet > wallet.balance} onGo={go} /></div>}
        </>}
      </header>
      {learn && <>
      <section className="band white">
        <h2>How long until the Grand?</h2>
        <p className="mt-3 text-lg text-soft">Keep betting $1 until the harbour fills. This uses its own money, not your wallet.</p>
        <button className="go mt-5" disabled={chase === 'going'} onClick={play}>{chase === 'going' ? 'Spinning' : chase ? 'Try again' : 'Spin until it lands'}</button>
        <div className="chase" aria-live="polite">{chase && chase !== 'going' && <>
          <p className="big">{chase.spins.toLocaleString('en-US')} spins</p>
          <p className="text-lg">{chase.found ? '' : 'It never landed, so we stopped. '}You'd bet {money(chase.spins)} and get back {money(Math.round(chase.back))}{chase.found ? ', including the $2,000 Grand' : ''}. That leaves you <b>{chase.back >= chase.spins ? 'ahead' : 'down'} {money(Math.round(chase.back - chase.spins))}</b>. At 600 spins an hour it takes {Math.max(1, Math.round(chase.spins / 600)).toLocaleString('en-US')} {Math.round(chase.spins / 600) > 1 ? 'hours' : 'hour'}.</p>
        </>}</div>
        <h2 className="mt-12 text-[clamp(26px,3vw,36px)]">What pays</h2>
        <p className="mt-3 text-soft">Three or more in a row from the left, on any of 10 lines. Amounts are for a {money(bet)} bet.</p>
        {odds && <div className="paylist">{odds.symbols.slice(0, 6).map((s, i) => <div key={s.name}><Icon s={i} /><b>{s.name}</b><span>{s.pays.map((p, k) => <i key={k}><small>{k + 3}×</small> {money(cent(p * bet))}</i>)}</span></div>)}
          <div><Icon s={6} /><b>Coin</b><p>Six or more start the harbour bonus, {oneIn(odds.harbour)} spins. A coin can be a Mini, Minor or Major.</p></div>
          <div><Icon s={7} /><b>Lighthouse</b><p>Three or more light the wheel, {oneIn(odds.beam)} spins. It holds six Mini slices, three Minor and one Major.</p></div>
        </div>}
      </section>
      <section className="band yellow">
        <h2>What the lights don't tell you</h2>
        <div className="mt-6 grid gap-7 md:grid-cols-3">
          <div><h3>Some wins are losses</h3><p className="mt-2">{odds && `About ${pct(odds.hits)} of spins here pay something, but ${pct(odds.short)} of all spins pay less than the bet.`} Real machines often celebrate those too.</p></div>
          <div><h3>No machine is due</h3><p className="mt-2">Every spin is drawn fresh. A thousand spins without a Major doesn't bring it any closer.</p></div>
          <div><h3>Speed is the real cost</h3><p className="mt-2">{odds && `This machine keeps ${pct(1 - odds.back, 1)}. At 600 spins an hour that's about ${money(Math.round(600 * (1 - odds.back)))} an hour on $1 bets.`} Many real machines keep more.</p></div>
        </div>
        <p className="mt-7 text-soft">Harbour Riches is our own machine, so we can show its exact odds. Real slots rarely show theirs, and they differ from one machine to the next.</p>
      </section>
      </>}
    </>
  )
}
