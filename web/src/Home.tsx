import { useEffect, useState } from 'react'
import { getBuiltins, message, usd, type Builtin } from './api'
import { Link } from './router'
import { useWheel } from './Wheel'

const ODDS: [string, string, number][] = [
  ['Red or black, odd or even, high or low', '1 to 1', 18],
  ['Dozen or column', '2 to 1', 12],
  ['Six line', '5 to 1', 6],
  ['Corner', '8 to 1', 4],
  ['Street', '11 to 1', 3],
  ['Split', '17 to 1', 2],
  ['Single number', '35 to 1', 1],
]

export function Home() {
  const { wheel, results, spin, choice } = useWheel()
  const [list, setList] = useState<Builtin[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    getBuiltins().then(setList, e => setError(message(e)))
  }, [])

  return (
    <>
      <header className="band hero">
        <div>
          <h1>Build a roulette strategy and see the real percentages</h1>
          <p className="lead">Set your own rules or start from a classic system. Every test plays 2,000 sessions and shows how often you'd finish ahead, finish behind or go broke. No system beats the house edge, and here you can see why.</p>
          <div className="acts"><Link className="btn go" to="/lab">Build and test</Link><button onClick={spin}>Spin the wheel</button></div>
          {choice}
          {results}
        </div>
        {wheel}
      </header>

      <section className="band">
        <h2>Eight classic systems</h2>
        <p className="lead">Open any of them in the lab, change the rules and save your own version.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="systems">
          {list.map(b => (
            <article key={b.key}>
              <h3>{b.name}</h3>
              <p>{b.how}</p>
              <p className="soft">{b.verdict}</p>
              <Link className="btn" to={'/lab?from=' + b.key}>Test {b.name}</Link>
            </article>
          ))}
        </div>
      </section>

      <section className="band red">
        <h2>Why doubling runs out</h2>
        <p className="lead">A Martingale player opening at $10 must stake $1,280 on the eighth spin of a losing run. Lose that too and $2,550 is gone, all in pursuit of a $10 profit. On a European wheel, the chance of meeting eight straight losses somewhere in 200 spins is about 37%.</p>
        <div className="streak">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i}><span>Spin {i + 1}</span><s style={{ width: 2 ** i / 1.28 + '%' }} /><span>{usd(10 * 2 ** i)}</span></div>
          ))}
        </div>
      </section>

      <section className="band deep">
        <h2>Pick the right wheel first</h2>
        <p className="lead">The house edge is the average share of every bet the casino keeps. It comes from the zeros: payouts are set as if they weren't there.</p>
        <div className="edges">
          <div><b>1.35%</b>French, on even-money bets, where zero returns half your stake</div>
          <div><b>2.70%</b>European, on every bet</div>
          <div><b>5.26%</b>American, on nearly every bet</div>
        </div>
        <table>
          <thead><tr><th>Bet</th><th>Pays</th><th>European chance</th><th>American chance</th></tr></thead>
          <tbody>{ODDS.map(([a, b, n]) => <tr key={a}><td>{a}</td><td>{b}</td><td>{(n / 0.37).toFixed(1)}%</td><td>{(n / 0.38).toFixed(1)}%</td></tr>)}
            <tr><td>First five (0, 00, 1, 2, 3)</td><td>6 to 1</td><td>Not offered</td><td>13.2%</td></tr>
          </tbody>
        </table>
      </section>
    </>
  )
}
