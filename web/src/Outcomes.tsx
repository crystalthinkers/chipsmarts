import { useState } from 'react'
import { money } from './wallet'

export type Bet = { name: string; covers: string[]; pays: number; amount: number }
type Row = { label: string; count: number; back: number; net: number }
const SHOWN = 6
const end = (net: number) => (net > 0 ? `Win ${money(net)}` : net < 0 ? `Lose ${money(-net)}` : 'Break even')

/** Every way one spin can end for these bets, best first. Pockets that leave you with the same money share a row. */
export function outcomes(bets: Bet[], pockets: string[]): Row[] {
  const staked = bets.reduce((a, b) => a + b.amount, 0)
  const groups = new Map<number, { pockets: string[]; sets: Map<string, string[]> }>()
  const all: string[][] = []
  for (const p of pockets) {
    const hit = bets.filter(b => b.covers.includes(p)), names = hit.map(b => b.name)
    const back = Math.round(hit.reduce((a, b) => a + b.amount * (b.pays + 1), 0))
    const g = groups.get(back) ?? { pockets: [], sets: new Map<string, string[]>() }
    g.pockets.push(p)
    if (!g.sets.has(names.join())) { g.sets.set(names.join(), names); all.push(names) }
    groups.set(back, g)
  }
  // "Red only" when another row has red landing together with something else.
  const say = (set: string[]) => set.join(' + ') + (all.some(o => o.length > set.length && set.every(n => o.includes(n))) ? ' only' : '')
  return [...groups].sort((a, b) => b[0] - a[0]).map(([back, g]) => {
    const sets = [...g.sets.values()]
    const label = !back ? 'Anything else' : sets.length <= 3 ? sets.map(say).join(' or ') : g.pockets.length <= 6 ? g.pockets.join(', ') : `${g.pockets.length} numbers`
    return { label, count: g.pockets.length, back, net: back - staked }
  })
}

/** The best and worst of one spin, in a few words. */
export function Gist({ bets, pockets }: { bets: Bet[]; pockets: string[] }) {
  const rows = outcomes(bets, pockets), wins = rows.filter(r => r.net > 0), losses = rows.filter(r => r.net < 0)
  const most = wins[0]?.net, least = wins[wins.length - 1]?.net, worst = losses[losses.length - 1]?.net
  return <span>{!wins.length ? 'No result makes a profit' : `Win ${money(least)}${most > least ? ` to ${money(most)}` : ''}`}{worst ? `, ${wins.length ? 'or ' : ''}lose ${losses.length > 1 ? 'up to ' : ''}${money(-worst)}` : ''}</span>
}

/** What the next spin could pay: each result, its chance, and the money it leaves you with. */
export function Outcomes({ bets, pockets, paid }: { bets: Bet[]; pockets: string[]; paid: number }) {
  const [all, setAll] = useState(false)
  const rows = outcomes(bets, pockets), staked = bets.reduce((a, b) => a + b.amount, 0)
  const average = rows.reduce((a, r) => a + r.net * r.count, 0) / pockets.length
  // A long list folds its middle into one row, so the chances on show still add up to 100%.
  const fold = !all && rows.length > SHOWN
  const list = fold ? rows.slice(0, SHOWN - 2) : rows, hidden = fold ? rows.slice(SHOWN - 2, -1) : []
  const chance = (count: number) => ((count / pockets.length) * 100).toFixed(1) + '%'
  const line = (r: Row) => (
    <tr key={r.back}>
      <th scope="row">{r.label}</th>
      <td>{chance(r.count)}</td>
      <td>{money(r.back)}</td>
      <td className={r.net > 0 ? 'up' : ''}>{end(r.net)}</td>
    </tr>
  )
  return (
    <section className="panel outcomes" aria-label="What this bet can pay">
      <table>
        <caption>If you spin with {money(staked)} on the table</caption>
        <thead><tr><th scope="col">Ball lands on</th><th scope="col">Chance</th><th scope="col">You get back</th><th scope="col">Win or lose</th></tr></thead>
        <tbody>
          {list.map(line)}
          {fold && <tr>
            <th scope="row">{hidden.length} other results</th>
            <td>{chance(hidden.reduce((a, r) => a + r.count, 0))}</td>
            <td>{money(hidden[hidden.length - 1].back)} to {money(hidden[0].back)}</td>
            <td>{hidden[hidden.length - 1].net > 0 ? 'Win' : hidden[0].net < 0 ? 'Lose' : 'Varies'}</td>
          </tr>}
          {fold && line(rows[rows.length - 1])}
        </tbody>
      </table>
      <p>{rows.length > SHOWN && <button type="button" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length} results`}</button>}<span>Over many spins, this bet costs you about <b>${Math.abs(average).toFixed(2)}</b> a spin.{paid > 0 && <> The house edge on your spins so far comes to <b>${paid.toFixed(2)}</b>.</>}</span></p>
    </section>
  )
}
