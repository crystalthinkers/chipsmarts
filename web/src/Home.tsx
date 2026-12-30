import { useEffect, useState } from 'react'
import { api, getBuiltins, message, STANDARD, usd, type BetSize, type Builtin, type Compared, type Report } from './api'
import { plan, round, useMoney } from './money'
import { Head, useLearn } from './Head'
import { Picker } from './Picker'
import { Practice } from './Practice'
import { Quiz } from './Quiz'
import { Compare, Outcome } from './Results'
import { Strategies } from './Strategies'
import { go, Link, useUrl } from './router'

const BETS: [string, number, number][] = [
  ['Red, black, odd, even, low or high', 18, 1],
  ['A dozen or a column', 12, 2],
  ['Six line: six numbers', 6, 5],
  ['Corner: four numbers', 4, 8],
  ['Street: three numbers', 3, 11],
  ['Split: two numbers', 2, 17],
  ['Straight up: one number', 1, 35],
]

const TOPICS = [
  { key: 'systems', name: 'Famous systems' }, { key: 'payouts', name: 'What bets pay' }, { key: 'wheels', name: 'Which wheel' },
  { key: 'doubling', name: 'Doubling after a loss' }, { key: 'quiz', name: 'Quiz' },
]

export function Home({ play }: { play: string | null }) {
  const [list, setList] = useState<(Builtin & { wheels: Compared[] })[]>()
  const learn = useLearn(), asked = useUrl().searchParams.get('topic'), topic = TOPICS.some(t => t.key === asked) ? asked! : 'systems'
  const [error, setError] = useState('')
  const [key, setKey] = useState('martingale')
  const cash = useMoney(), own = plan(cash)
  const [sizes, setSizes] = useState<BetSize[]>()
  const [wheel, setWheel] = useState('european')
  const shown = list?.find(b => b.key === key)
  useEffect(() => {
    if (!learn) return // The table opens faster without playing every system first.
    const stop = new AbortController()
    const load = async () => {
      const classics = await getBuiltins()
      const run = (wheel: string) => api<Report>('/simulate', 'POST', { strategy: classics[0].strategy, settings: { ...STANDARD, ...plan(cash), wheel } }, stop.signal)
      const [eu, us] = await Promise.all([run('european'), run('american')])
      const at = (r: Report, key: string) => r.compare.find(c => c.key === key)?.stats
      setList(classics.map(b => ({ ...b, wheels: [['european', 'European, 0', at(eu, b.key)], ['american', 'American, 0 and 00', at(us, b.key)]].flatMap(([key, name, stats]) => (stats ? [{ key, name, stats } as Compared] : [])) })))
    }
    load().then(() => setError(''), e => !stop.signal.aborted && setError(message(e)))
    return () => stop.abort()
  }, [cash, learn])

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
      <header className={learn ? 'band hero slim' : 'band hero'}>
        {learn && <Head title="Roulette" home="/" test />}
        <div hidden={learn}><Practice play={play} /></div>
      </header>
      {learn && <section className="band white lesson-page">
        <Picker list={TOPICS} value={topic} pick={t => go(`/?${play ? `play=${play}&` : ''}view=learn&topic=${t.key}`, true)} />
        {topic === 'systems' ? <>
        <h2>Do the famous systems work?</h2>
        <p className="mt-3 text-lg text-soft">Each chip is one session in a hundred: 200 spins, starting with {usd(cash)} and opening at {usd(own.openingBet)}.</p>
        {error && <p className="rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
        {list && shown ? <>
          <div className="system mt-5 grid items-center gap-x-16 gap-y-6 rounded-3xl bg-mist p-5 sm:p-10 md:grid-cols-2">
            <div>
              <Strategies list={list} value={key} label={shown.name} pick={k => { setKey(k); if (!list.find(b => b.key === k)!.wheels.some(w => w.key === wheel)) setWheel('european') }} />
              <p>{shown.how}</p>
              <p><b>For example:</b> {shown.example}</p>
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
          {sizes && <details className="mt-5"><summary><b>How big should your first bet be?</b></summary><div className="fields">
            <Compare rows={sizes.map(s => ({ key: String(s.openingBet), name: usd(s.openingBet), stats: s.stats }))} on={String(own.openingBet)} first="Opening bet" />
            <p className="text-[15px] text-soft">Smaller bets cost less on average and make your money last longer.</p>
          </div></details>}
        </> : !error && <p className="mt-3 text-lg text-soft">Playing the sessions…</p>}
        </> : topic === 'payouts' ? <>
        <h2>Bigger payouts, same cost</h2>
        <p className="mt-3 text-lg text-soft">Long shots pay more because they win less. On a European wheel every one of these bets costs you the same on average: $2.70 for each $100 you put down.</p>
        <div className="bets">
          <div className="text-[15px] text-soft"><span>Chance to win a spin</span><span /><span>European</span><span>American</span><span /></div>
          {BETS.map(([name, n, pays]) => (
            <div key={n}><span>{name}</span><div className="bar"><i style={{ width: (n / 18) * 100 + '%' }} /></div><b>{(n / 0.37).toFixed(1)}%</b><span>{(n / 0.38).toFixed(1)}%</span><span>pays {pays} to 1</span></div>
          ))}
        </div>
        </> : topic === 'wheels' ? <>
        <h2>The wheel you choose changes the price</h2>
        <p className="mt-3 text-lg text-soft">This is what the house keeps on average. Every zero on the wheel makes each bet cost more.</p>
        <div className="mt-5 grid gap-7 leading-snug sm:grid-cols-3">
          <div><b className="mb-1 block font-display text-[clamp(38px,5.4vw,64px)] leading-none font-extrabold tracking-tight">$1.35</b>per $100 on a French table, for even-money bets, because zero returns half your stake</div>
          <div><b className="mb-1 block font-display text-[clamp(38px,5.4vw,64px)] leading-none font-extrabold tracking-tight">$2.70</b>per $100 on a European wheel with a single 0</div>
          <div><b className="mb-1 block font-display text-[clamp(38px,5.4vw,64px)] leading-none font-extrabold tracking-tight">$5.26</b>per $100 on an American wheel with 0 and 00</div>
        </div>
        </> : topic === 'doubling' ? <>
        <h2>Why doubling after a loss runs out</h2>
        <p className="mt-3 text-lg text-soft">Start at $10 and an eighth straight loss takes your total to $2,550, all in pursuit of a $10 profit. In 200 spins on a European wheel, the chance of a losing run that long is about 37%.</p>
        <div className="streak">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i}><span>Spin {i + 1}</span><s style={{ width: 2 ** i / 1.28 + '%' }} /><b>{usd(10 * 2 ** i)}</b></div>
          ))}
        </div>
        </> : <>
        <h2>Six questions before you play</h2>
        <Quiz />
        </>}
      </section>}
    </>
  )
}
