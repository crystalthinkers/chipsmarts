import { useEffect, useState } from 'react'
import { api, getBuiltins, message, STANDARD, usd, type BetSize, type Builtin, type Compared, type Report } from './api'
import { Money, plan, round, setMoney, useMoney } from './money'
import { Picker } from './Picker'
import { Practice } from './Practice'
import { Quiz } from './Quiz'
import { Compare, Outcome } from './Results'
import { Link } from './router'

const BETS: [string, number, number][] = [
  ['Red, black, odd, even, low or high', 18, 1],
  ['A dozen or a column', 12, 2],
  ['Six line: six numbers', 6, 5],
  ['Corner: four numbers', 4, 8],
  ['Street: three numbers', 3, 11],
  ['Split: two numbers', 2, 17],
  ['Straight up: one number', 1, 35],
]

export function Home({ play }: { play: string | null }) {
  const [list, setList] = useState<(Builtin & { wheels: Compared[] })[]>()
  const [error, setError] = useState('')
  const [key, setKey] = useState('martingale')
  const cash = useMoney(), own = plan(cash)
  const [sizes, setSizes] = useState<BetSize[]>()
  const [wheel, setWheel] = useState('european')
  const shown = list?.find(b => b.key === key)
  useEffect(() => {
    const stop = new AbortController()
    const load = async () => {
      const classics = await getBuiltins()
      const run = (wheel: string) => api<Report>('/simulate', 'POST', { strategy: classics[0].strategy, settings: { ...STANDARD, ...plan(cash), wheel } }, stop.signal)
      const [eu, us] = await Promise.all([run('european'), run('american')])
      const at = (r: Report, key: string) => r.compare.find(c => c.key === key)!.stats
      setList(classics.map(b => ({ ...b, wheels: [{ key: 'european', name: 'European, 0', stats: at(eu, b.key) }, { key: 'american', name: 'American, 0 and 00', stats: at(us, b.key) }] })))
    }
    load().then(() => setError(''), e => !stop.signal.aborted && setError(message(e)))
    return () => stop.abort()
  }, [cash])

  // The same system with smaller and larger opening bets.
  useEffect(() => {
    if (!shown) return
    const stop = new AbortController()
    const openings = [...new Set([0.005, 0.01, 0.02, 0.05, 0.1].map(x => round(cash * x)))]
    api<BetSize[]>('/sizes', 'POST', { strategy: shown.strategy, settings: { ...STANDARD, ...plan(cash), wheel }, openings }, stop.signal)
      .then(setSizes, e => !stop.signal.aborted && setError(message(e)))
    return () => stop.abort()
  }, [cash, key, wheel, !list])

  return (
    <>
      <header className="band hero">
        <Practice play={play} />
      </header>

      <section className="band white">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
          <h2>Do the famous systems work?</h2>
          <Money id="cash-systems" value={cash} set={setMoney} />
        </div>
        <p className="mt-3 text-lg text-soft">We played each one for 2,000 sessions of 200 spins, starting with {usd(cash)} and opening at {usd(own.openingBet)}. Each chip below is one session in a hundred.</p>
        {error && <p className="rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
        {list && shown ? <>
          <Picker list={list} value={shown.key} pick={b => setKey(b.key)} />
          <div className="system mt-5 grid items-center gap-x-16 gap-y-6 rounded-3xl bg-mist p-5 sm:p-10 md:grid-cols-2">
            <div>
              <h3>{shown.name}</h3>
              <p>{shown.how}</p>
              <p className="text-soft">{shown.verdict}</p>
              <div className="flex flex-wrap gap-2.5"><Link className="btn go" to={'/?play=' + shown.key}>Play it with a coach</Link><Link className="btn" to={'/lab?from=' + shown.key}>Change it and test it</Link></div>
            </div>
            <div className="grid gap-4">
              <div className="choice flex" role="group" aria-label="Wheel type">
                {shown.wheels.map(w => <button key={w.key} aria-pressed={w.key === wheel} onClick={() => setWheel(w.key)}>{w.name}</button>)}
              </div>
              <Outcome stats={shown.wheels.find(w => w.key === wheel)!.stats} />
            </div>
          </div>
          {sizes && <>
            <h3 className="mt-9 mb-3">How big should your first bet be with {usd(cash)}?</h3>
            <Compare rows={sizes.map(s => ({ key: String(s.openingBet), name: usd(s.openingBet), stats: s.stats }))} on={String(own.openingBet)} first="Opening bet" />
            <p className="mt-3 text-[15px] text-soft">{shown.name} over 200 spins on {wheel === 'american' ? 'an American' : 'a European'} wheel. Smaller bets cost less on average and make your money last longer.</p>
          </>}
          <h3 className="mt-9 mb-3">{shown.name} on each wheel</h3>
          <Compare rows={shown.wheels} on={wheel} first="Wheel" chance />
          <p className="mt-3 text-[15px] text-soft">Every system can be played on both wheels, and none was made to beat either one. The European wheel gives each of them better odds.</p>
        </> : !error && <p className="mt-3 text-lg text-soft">Playing the sessions…</p>}
      </section>

      <section className="band white">
        <h2>Bigger payouts, same cost</h2>
        <p className="mt-3 text-lg text-soft">Long shots pay more because they win less. On a European wheel every one of these bets costs you the same on average: $2.70 for each $100 you put down.</p>
        <div className="bets">
          <div className="text-[15px] text-soft"><span>Chance to win a spin</span><span /><span>European</span><span>American</span><span /></div>
          {BETS.map(([name, n, pays]) => (
            <div key={n}><span>{name}</span><div className="bar"><i style={{ width: (n / 18) * 100 + '%' }} /></div><b>{(n / 0.37).toFixed(1)}%</b><span>{(n / 0.38).toFixed(1)}%</span><span>pays {pays} to 1</span></div>
          ))}
        </div>
        <h3>The wheel you choose changes the price</h3>
        <div className="mt-5 grid gap-7 leading-snug sm:grid-cols-3">
          <div><b className="mb-1 block font-display text-[clamp(38px,5.4vw,64px)] leading-none font-extrabold tracking-tight">$1.35</b>per $100 on a French table, for even-money bets, because zero returns half your stake</div>
          <div><b className="mb-1 block font-display text-[clamp(38px,5.4vw,64px)] leading-none font-extrabold tracking-tight">$2.70</b>per $100 on a European wheel with a single 0</div>
          <div><b className="mb-1 block font-display text-[clamp(38px,5.4vw,64px)] leading-none font-extrabold tracking-tight">$5.26</b>per $100 on an American wheel with 0 and 00</div>
        </div>
      </section>

      <section className="band yellow">
        <h2>Why doubling after a loss runs out</h2>
        <p className="mt-3 text-lg text-soft">Start at $10 and an eighth straight loss takes your total to $2,550, all in pursuit of a $10 profit. In 200 spins on a European wheel, the chance of a losing run that long is about 37%.</p>
        <div className="streak">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i}><span>Spin {i + 1}</span><s style={{ width: 2 ** i / 1.28 + '%' }} /><b>{usd(10 * 2 ** i)}</b></div>
          ))}
        </div>
      </section>

      <section className="band white">
        <h2>Six questions before you play</h2>
        <Quiz />
      </section>

      <section className="band own">
        <h2>Have a system of your own?</h2>
        <p className="mt-3 text-lg text-soft">Set the rules, from what you bet on to when you walk away, and see what would happen over 2,000 sessions.</p>
        <Link className="btn go" to="/lab?from=build">Test your strategy</Link>
      </section>
    </>
  )
}
