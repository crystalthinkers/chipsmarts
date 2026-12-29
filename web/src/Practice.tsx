import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { usd } from './api'
import { colour, isRed, order, Wheel } from './Wheel'

type Spot = { id: string; label: string; name: string; covers: string[]; pays: number; kind: string; place: CSSProperties }
type Chip = { id: string; amount: number }

const nums = (f: (n: number) => boolean) => Array.from({ length: 36 }, (_, i) => i + 1).filter(f).map(String)

/** Every place to put a chip. --c/--r place it on the wide table, --mc/--mr on the upright phone table. */
function spots(american: boolean): Spot[] {
  const at = (c: number, cs: number, r: number, rs: number, mc: number) =>
    ({ '--c': c, '--cs': cs, '--r': r, '--rs': rs, '--mc': mc }) as CSSProperties
  const spot = (id: string, label: string, name: string, covers: string[], place: CSSProperties, kind = ''): Spot =>
    ({ id, label, name, covers, pays: 36 / covers.length - 1, kind, place })
  const list = american
    ? [spot('n00', '00', 'Double zero', ['00'], at(1, 1, 1, 3, 6), 'zero'), spot('n0', '0', 'Zero', ['0'], at(1, 1, 4, 3, 3), 'zero')]
    : [spot('n0', '0', 'Zero', ['0'], at(1, 1, 1, 6, 3), 'zero')]
  for (let n = 1; n <= 36; n++) {
    const lane = (n - 1) % 3 // 0 is the row nearest the player
    list.push(spot('n' + n, String(n), 'Number ' + n, [String(n)], at(Math.ceil(n / 3) + 1, 1, 5 - lane * 2, 2, 3 + lane * 2), isRed(String(n)) ? 'red' : 'black'))
  }
  ;['First', 'Second', 'Third'].forEach((w, i) => {
    list.push(spot('col' + i, '2 to 1', w + ' column', nums(n => (n - 1) % 3 === i), at(14, 1, 5 - i * 2, 2, 3 + i * 2)))
    list.push(spot('dozen' + i, `${i * 12 + 1} to ${i * 12 + 12}`, w + ' dozen', nums(n => Math.ceil(n / 12) === i + 1), at(2 + i * 4, 4, 7, 1, 2)))
  })
  const outside: [string, string, (n: number) => boolean, string?][] = [
    ['1 to 18', 'Low numbers', n => n <= 18], ['Even', 'Even', n => n % 2 === 0], ['Red', 'Red', n => isRed(String(n)), 'red'],
    ['Black', 'Black', n => !isRed(String(n)), 'black'], ['Odd', 'Odd', n => n % 2 === 1], ['19 to 36', 'High numbers', n => n > 18],
  ]
  outside.forEach(([label, name, f, kind], i) => list.push(spot('out' + i, label, name, nums(f), at(2 + i * 2, 2, 8, 1, 1), kind)))
  return list
}

const VALUES = [1, 5, 25, 100]
const TRIES: [string, Chip[]][] = [
  ['Red', [{ id: 'out2', amount: 25 }]],
  ['Lucky 17', [{ id: 'n17', amount: 5 }]],
  ['Two dozens', [{ id: 'dozen0', amount: 25 }, { id: 'dozen1', amount: 25 }]],
  ['Red and black', [{ id: 'out2', amount: 25 }, { id: 'out3', amount: 25 }]],
]
const money = (n: number) => '$' + n.toLocaleString('en-US')

export function Practice() {
  const [american, setAmerican] = useState(false)
  const [chips, setChips] = useState<Chip[]>([{ id: 'out2', amount: 25 }, { id: 'n17', amount: 5 }])
  const [last, setLast] = useState<Chip[]>([])
  const [value, setValue] = useState(5)
  const [focus, setFocus] = useState('')
  const [turn, setTurn] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [result, setResult] = useState<{ pocket: string; staked: number; net: number }>()
  const [past, setPast] = useState<string[]>([])
  const [tally, setTally] = useState({ spins: 0, bet: 0, net: 0, cost: 0 })
  const timer = useRef(0)
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const table = spots(american), byId = new Map(table.map(s => [s.id, s]))
  const pockets = order(american).length
  const staked = chips.reduce((a, c) => a + c.amount, 0)
  const balance = 1000 + tally.net - (spinning || !result || chips.length ? staked : 0)
  const seen = byId.get(focus) ?? byId.get('out2')!
  const covered = new Set(chips.flatMap(c => byId.get(c.id)?.covers ?? []))
  const totals = new Map<string, number>()
  chips.forEach(c => totals.set(c.id, (totals.get(c.id) ?? 0) + c.amount))

  const place = (id: string) => {
    if (spinning) return
    setFocus(id)
    setResult(undefined)
    if (value <= balance) setChips([...chips, { id, amount: value }])
  }
  const spin = () => {
    if (spinning || !chips.length) return
    const i = Math.floor(Math.random() * pockets), pocket = order(american)[i]
    setSpinning(true)
    setResult(undefined)
    setTurn(t => Math.ceil(t / 360) * 360 + 1080 - (i * 360) / pockets)
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    // On a phone the wheel sits above the table, so bring it into view.
    if (matchMedia('(max-width: 900px)').matches) top.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' })
    timer.current = window.setTimeout(() => {
      const back = chips.reduce((a, c) => a + (byId.get(c.id)!.covers.includes(pocket) ? c.amount * (byId.get(c.id)!.pays + 1) : 0), 0)
      const net = back - staked
      setTally(t => ({ spins: t.spins + 1, bet: t.bet + staked, net: t.net + net, cost: t.cost + (staked * (pockets - 36)) / pockets }))
      setResult({ pocket, staked, net })
      setPast(h => [pocket, ...h].slice(0, 6))
      setLast(chips)
      setChips([])
      setSpinning(false)
    }, still ? 0 : 4000)
  }
  const swap = (next: boolean) => {
    if (spinning || next === american) return
    setAmerican(next)
    setTurn(0)
    setResult(undefined)
    setPast([])
    setChips(chips.filter(c => c.id !== 'n00'))
    setLast(last.filter(c => c.id !== 'n00'))
  }
  const lastTotal = last.reduce((a, c) => a + c.amount, 0)

  return (
    <div className="practice">
      <div className="spinner" ref={top}>
        <Wheel american={american} turn={turn} rolling={spinning} result={result?.pocket} />
        {result && result.net > 0 && <div className="burst" aria-hidden="true">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ '--a': i * 22.5 + 'deg', '--d': 130 + (i % 4) * 32 + 'px' } as CSSProperties} />)}</div>}
        <div className="choice" role="group" aria-label="Wheel type">
          <button aria-pressed={!american} disabled={spinning} onClick={() => swap(false)}>European, 0</button>
          <button aria-pressed={american} disabled={spinning} onClick={() => swap(true)}>American, 0 and 00</button>
        </div>
        <div className="past"><span>{past.length ? 'Last spins' : 'Your spins will show here'}</span>{past.map((n, i) => <i key={past.length - i} style={{ background: colour(n) }}>{n}</i>)}</div>
      </div>
      <div className="play">
        <p className="tip" aria-live="polite">
          {!focus && !result && !spinning ? <><b>Pick a chip, tap the table, then spin.</b> We've placed $30 to get you started.</>
          : spinning ? <><b>No more bets.</b> The ball is rolling.</>
          : result ? <><b className={result.net > 0 ? 'won' : ''}>{result.net > 0 ? `You won ${money(result.net)}.` : result.net < 0 ? `You lost ${money(-result.net)}.` : 'You broke even.'}</b> Place new chips or repeat your last bet.</>
          : chips.length > 1 && focus === chips[chips.length - 1].id ? <><b>{money(staked)} on the table</b> covers {covered.size} of {pockets} pockets, so {((covered.size / pockets) * 100).toFixed(1)}% of spins pay you something.</>
          : <><b>{seen.name}</b> covers {seen.covers.length} of {pockets} pockets, wins {((seen.covers.length / pockets) * 100).toFixed(1)}% of spins and pays {seen.pays} to 1.</>}
        </p>
        <div className="felt" onMouseLeave={() => chips.length && setFocus(chips[chips.length - 1].id)}>
          {table.map(s => {
            const total = totals.get(s.id)
            const hot = result ? s.covers.includes(result.pocket) : s.covers.every(n => seen.covers.includes(n)) && s.covers.length <= seen.covers.length
            return (
              <button key={s.id} className={`${s.kind} ${/^(dozen|out)/.test(s.id) ? 'wide' : ''} ${hot ? 'hot' : ''}`} style={s.place}
                aria-label={`${s.name}, pays ${s.pays} to 1${total ? `, ${money(total)} bet` : ''}`}
                onClick={() => place(s.id)} onMouseEnter={() => !spinning && setFocus(s.id)} onFocus={() => !spinning && setFocus(s.id)}>
                {s.label}{total && <em>{total}</em>}
              </button>
            )
          })}
        </div>
        <div className="tries">
          <span>Try a bet:</span>
          {TRIES.map(([name, bet]) => <button key={name} disabled={spinning} onClick={() => {
            const total = bet.reduce((a, c) => a + c.amount, 0)
            if (total > balance + staked) return
            setChips(bet); setResult(undefined); setFocus(bet[0].id)
          }}>{name}</button>)}
        </div>
        <div className="controls">
          <div className="values" role="group" aria-label="Chip value">
            {VALUES.map(v => <button key={v} className={'chip v' + v} aria-pressed={v === value} aria-label={`$${v} chip`} onClick={() => setValue(v)}>{v}</button>)}
          </div>
          <button className="go spin" disabled={spinning || !chips.length} onClick={spin}>{spinning ? 'Spinning' : 'Spin'}</button>
          <button disabled={spinning || !chips.length} onClick={() => setChips(chips.slice(0, -1))}>Undo</button>
          <button disabled={spinning || !chips.length} onClick={() => setChips([])}>Clear</button>
          <button disabled={spinning || !last.length || !!chips.length || lastTotal > balance} onClick={() => { setChips(last); setResult(undefined) }}>Repeat bet</button>
        </div>
        <dl>
          <div><dt>Play money</dt><dd>{money(balance)}</dd></div>
          <div><dt>On the table</dt><dd>{money(staked)}</dd></div>
          <div><dt>After {tally.spins} {tally.spins === 1 ? 'spin' : 'spins'}</dt><dd>{tally.net > 0 ? '+' : ''}{usd(tally.net)}</dd></div>
          <div><dt>House edge so far</dt><dd>{tally.cost ? '−' : ''}${tally.cost.toFixed(2)}</dd></div>
        </dl>
        {balance < 1 && !chips.length && !spinning && <button className="go" onClick={() => { setTally({ spins: 0, bet: 0, net: 0, cost: 0 }); setLast([]); setResult(undefined) }}>Start again with $1,000</button>}
      </div>
    </div>
  )
}
