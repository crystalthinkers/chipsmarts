import { useEffect, useRef, useState } from 'react'
import { pct, usd, type Compared, type Report, type Settings, type Stats } from './api'
import { colour } from './Wheel'

export function Outcome({ stats }: { stats: Stats }) {
  const parts = [['ahead', stats.ahead, 'finish ahead'], ['behind', stats.behind, 'finish level or behind'], ['broke', stats.broke, 'go broke']] as const
  // One chip for each session in a hundred.
  const up = Math.round(stats.ahead * 100), down = Math.min(100 - up, Math.round(stats.broke * 100))
  return (
    <div className="grid content-start gap-3">
      <div className="hundred" aria-hidden="true">{Array.from({ length: 100 }, (_, i) => <i key={i} className={i < up ? 'ahead' : i < 100 - down ? 'behind' : 'broke'} />)}</div>
      <div className="shares grid grid-cols-3 gap-3 text-[15px] leading-tight text-soft">{parts.map(([k, v, text]) => <div key={k}><b className={k}>{pct(v)}</b>{text}</div>)}</div>
    </div>
  )
}

function Paths({ paths, settings }: { paths: Report['paths']; settings: Settings }) {
  const ref = useRef<SVGSVGElement>(null)
  const [w, setW] = useState(700)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [])
  const h = 320, start = settings.bankroll
  const top = Math.max(start * 1.25, ...paths.flat().map(p => p[1])) * 1.04
  const x = (i: number) => (i / settings.spins) * (w - 4) + 2
  const y = (v: number) => h - 26 - (v / top) * (h - 40)
  return (
    <svg ref={ref} className="paths" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Bankroll over time for 40 simulated sessions">
      {paths.map((p, i) => (
        <path key={i} d={'M' + p.map(([a, b]) => x(a).toFixed(1) + ' ' + y(b).toFixed(1)).join('L')} fill="none" stroke={p[p.length - 1][1] > start ? '#2438d6' : '#d81e3a'} strokeWidth="1.4" opacity=".5" />
      ))}
      <path d={`M0 ${y(start)}H${w}`} stroke="#10143a" strokeDasharray="5 5" />
      <path d={`M0 ${y(0)}H${w}`} stroke="#10143a" opacity=".6" />
      <text x="2" y={h - 6}>$0, spin 1</text>
      <text x={w - 2} y={h - 6} textAnchor="end">spin {settings.spins}</text>
      <text x="6" y={y(start) - 7} className="start">Start {usd(start)}</text>
    </svg>
  )
}

export function Compare({ rows, on, first, chance }: { rows: Compared[]; on: string; first: string; chance?: boolean }) {
  return (
    <div className={chance ? 'cmp five' : 'cmp'}>
      <div className="h"><span>{first}</span><span>Finish ahead</span>{chance && <span>Win a spin</span>}<span>Go broke</span><span>Average cost</span></div>
      {rows.map(r => (
        <div key={r.key} className={r.key === on ? 'on' : ''}>
          <span>{r.name}</span>
          <div className="bar"><i style={{ width: r.stats.ahead * 100 + '%' }} /><em className={r.stats.ahead > 0.3 ? 'in' : ''}>{pct(r.stats.ahead)}</em></div>
          {chance && <span>{pct(r.stats.winChance, 1)}</span>}<span>{pct(r.stats.broke)}</span><span>{usd(r.stats.averageCost)}</span>
        </div>
      ))}
    </div>
  )
}

export function Results({ report, settings, name, hideKey }: { report: Report; settings: Settings; name: string; hideKey?: string }) {
  const s = report.stats
  const figures: [string, string][] = [
    [usd(s.medianFinish), 'typical finish'],
    [`${usd(s.lowFinish)} to ${usd(s.highFinish)}`, 'range of the middle 80%'],
    [pct(s.houseEdge, 2), 'house edge on each dollar'],
    [pct(s.winChance, 1), 'chance to win a spin'],
    [usd(s.averageWagered), 'bet in total, on average'],
    [usd(s.topBet), 'top bet in 9 of 10 sessions'],
  ]
  const rows = [{ key: 'you', name, stats: s }, ...report.compare.filter(c => c.key !== hideKey)].sort((a, b) => b.stats.ahead - a.stats.ahead)
  return (
    <>
      <h2 className="verdict text-[clamp(22px,2.6vw,30px)] leading-tight">{Math.round(s.ahead * 100)} of 100 sessions finish ahead, yet the average session costs {usd(s.averageCost)}</h2>
      <Outcome stats={s} />
      <div className="grid grid-cols-2 gap-4 border-t border-rule pt-4 text-[15px] leading-tight text-soft sm:grid-cols-3">{figures.slice(0, 3).map(([a, b]) => <div key={b}><b className="block text-[21px] text-ink">{a}</b>{b}</div>)}</div>
      <details><summary><b>Forty nights at the table</b></summary><div className="fields">
      <Paths paths={report.paths} settings={settings} />
      <p className="text-[15px] text-soft">40 of the 2,000 sessions. Blue lines finish ahead, red lines finish level or behind.</p>

      </div></details>
      <details><summary><b>One session, spin by spin</b></summary><div className="fields">
      <div className="chips">
        {report.sample.map((c, i) => (
          <div key={i}><b style={{ background: colour(c.pocket), outlineColor: colour(c.pocket) }}>{c.pocket}</b>bet {usd(c.stake)}<br />{c.net > 0 ? 'won ' + usd(c.net) : c.net < 0 ? 'lost ' + usd(-c.net) : 'level'}</div>
        ))}
      </div>

      </div></details>
      <details><summary><b>European or American wheel?</b></summary><div className="fields">
      <Compare rows={report.wheels.map(w => (w.key === settings.wheel ? { ...w, stats: s } : w))} on={settings.wheel} first="Wheel" chance />
      <p className="text-[15px] text-soft">The same strategy at every wheel that offers its bets. The extra 00 lowers your chance on every spin.</p>

      </div></details>
      <details><summary><b>Against the classics</b></summary><div className="fields">
      <Compare rows={rows} on="you" first="Strategy" />
      <p className="text-[15px] text-soft">Average cost is the house edge multiplied by the average amount bet. Percentages come from random simulation and move by a point or two between runs.</p>
      </div></details>
      <details><summary><b>More numbers</b></summary><div className="fields grid grid-cols-2 text-[15px] leading-tight text-soft sm:grid-cols-3">{figures.slice(3).map(([a, b]) => <div key={b}><b className="block text-[21px] text-ink">{a}</b>{b}</div>)}</div></details>
    </>
  )
}
