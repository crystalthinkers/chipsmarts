import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { api, COVERS, coverText, getBuiltins, message, moveText, pct, STANDARD, STATIC, type Builtin, type Draft, type Progression, type Report, type Saved, type Settings, type Step, type Strategy, type User } from './api'
import { getMoney, plan } from './money'
import { Results } from './Results'
import { Strategies } from './Strategies'
import { canon } from './table'
import { go, Link } from './router'
import { readShare, shareUrl } from './share'

const DRAFT = 'chipsmarts-draft'
export const PLAY = 'chipsmarts-play'

function Num({ label, value, set, min, max, step = 'any' }: { label: string; value: number; set: (n: number) => void; min: number; max: number; step?: number | 'any' }) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    setText(t => (t !== '' && Number(t) === value ? t : String(value)))
  }, [value])
  const bad = text === '' || !(Number(text) >= min && Number(text) <= max)
  return (
    <label>{label}
      <input type="number" inputMode="decimal" min={min} max={max} step={step} value={text} aria-invalid={bad}
        onChange={e => {
          setText(e.target.value)
          const n = Number(e.target.value)
          if (e.target.value !== '' && n >= min && n <= max) set(n)
        }}
        onBlur={() => bad && setText(String(value))} />
      {bad && <small>Between {min} and {max.toLocaleString('en-US')}</small>}
    </label>
  )
}

function Pick<T extends string>({ label, value, set, options }: { label: string; value: T; set: (v: T) => void; options: [T, string][] }) {
  return <label>{label}<select value={value} onChange={e => set(e.target.value as T)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
}

function Covers({ label, value, set, american }: { label: string; value: string; set: (v: string) => void; american: boolean }) {
  const list = COVERS[american ? 'american' : 'european']
  return (
    <label>{label}
      <select value={value} onChange={e => set(e.target.value)}>
        {!list.some(([k]) => k === value) && <option value={value}>Not on this wheel</option>}
        {[...new Set(list.map(c => c[2]))].map(group => (
          <optgroup key={group} label={group}>{list.filter(c => c[2] === group).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</optgroup>
        ))}
      </select>
    </label>
  )
}

/** A rule in plain words. The engine stores a decrease as a negative change. */
function StepField({ label, value, set, sign }: { label: string; value: Step; set: (s: Step) => void; sign: number }) {
  type Kind = 'same' | 'reset' | 'percent+' | 'percent-' | 'units+' | 'units-'
  const down = 'by' in value && value.by < 0
  const [kind, setKind] = useState<Kind>('by' in value ? `${value.op}${down ? '-' : '+'}` : value.op)
  const pick = (k: Kind) => {
    setKind(k)
    if (k === 'same' || k === 'reset') return set({ op: k })
    const op = k.slice(0, -1) as 'percent' | 'units', by = op === 'percent' ? (sign > 0 ? 100 : 50) : 1
    set({ op, by: k.endsWith('-') ? -by : by })
  }
  const flip = kind.endsWith('-') ? -1 : 1
  return (
    <div className="grid gap-2">
      <Pick label={label} value={kind} set={pick} options={[
        ['same', 'Keep the same bet'], ['reset', 'Go back to the opening bet'],
        ['percent+', 'Increase by a percentage'], ['percent-', 'Decrease by a percentage'],
        ['units+', 'Increase by opening bets'], ['units-', 'Decrease by opening bets']]} />
      {value.op === 'percent' && <Num label={flip > 0 ? 'Increase (%)' : 'Decrease (%)'} value={Math.abs(value.by)} set={by => set({ op: 'percent', by: by * flip })} min={0} max={flip > 0 ? 900 : 95} />}
      {value.op === 'units' && <Num label="Opening bets" value={Math.abs(value.by)} set={by => set({ op: 'units', by: by * flip })} min={0} max={100} />}
    </div>
  )
}

function Line({ label = 'Your line', line, set }: { label?: string; line: number[]; set: (l: number[]) => void }) {
  const [text, setText] = useState(line.join(', '))
  const parse = (t: string) => t.split(/[\s,]+/).filter(Boolean).map(Number)
  const ok = (l: number[]) => l.length > 0 && l.length <= 20 && l.every(n => n >= 0.1 && n <= 100)
  return (
    <label>{label}
      <input value={text} aria-invalid={!ok(parse(text))} onChange={e => { setText(e.target.value); const l = parse(e.target.value); if (ok(l)) set(l) }} />
      {!ok(parse(text)) && <small>Up to 20 numbers with commas between them, such as 1, 2, 3, 4</small>}
    </label>
  )
}

const Group = ({ title, now, open, children }: { title: string; now?: string; open?: boolean; children: ReactNode }) => (
  <details open={open}><summary><b>{title}</b>{now && <span>{now}</span>}</summary><div className="fields">{children}</div></details>
)

function Rules({ s, american, open, set, limit, setLimit }: { s: Strategy; american: boolean; open: boolean; set: (s: Strategy) => void; limit: number; setLimit: (n: number) => void }) {
  const p = s.progression
  const total = Math.round(s.legs.reduce((a, l) => a + l.share, 0) * 10) / 10
  const leg = (i: number, change: Partial<Strategy['legs'][number]>) => set({ ...s, legs: s.legs.map((l, j) => (i === j ? { ...l, ...change } : l)) })
  const prog = (progression: Progression) => set({ ...s, progression })
  return (
    <>
      <Group title="Your bet" now={coverText(s)} open={open}>
        {s.legs.map((l, i) => (
          <div className="grid grid-cols-[minmax(0,1fr)_84px_auto] items-end gap-2.5" key={i}>
            <Covers label={i ? 'And on' : 'Bet on'} value={canon(l.cover)} set={cover => leg(i, { cover })} american={american} />
            <Num label="Share (%)" value={Math.round(l.share * 100) / 100} set={share => leg(i, { share })} min={0.1} max={100} />
            {s.legs.length > 1 && <button type="button" aria-label={'Remove bet ' + (i + 1)} onClick={() => set({ ...s, legs: s.legs.filter((_, j) => j !== i) })}>Remove</button>}
          </div>
        ))}
        {total !== 100 && <p className="rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">Shares add up to {total}%. They need to total 100%.</p>}
        <div className="flex flex-wrap gap-2.5">
          {s.legs.length < 10 && <button type="button" onClick={() => set({ ...s, legs: [...s.legs, { cover: 'n0', share: total < 100 ? Math.round((100 - total) * 10) / 10 : 10 }] })}>Add a bet</button>}
          {total !== 100 && <button type="button" onClick={() => {
            const even = Math.floor(1000 / s.legs.length) / 10
            set({ ...s, legs: s.legs.map((l, i) => ({ ...l, share: i ? even : Math.round((100 - even * (s.legs.length - 1)) * 10) / 10 })) })
          }}>Split evenly</button>}
        </div>
        <div className="grid grid-cols-2 items-end gap-3">
          <Pick label="Opening bet is" value={s.stake.type} set={type => set({ ...s, stake: type === 'percent' ? { type, pct: 2 } : { type } })} options={[['fixed', 'Fixed amount'], ['percent', '% of bankroll']]} />
        </div>
      </Group>
      <Group title="After each spin" now={moveText(s)} open={open}>
        <Pick label="Progression" value={p.type} set={type => prog(
          type === 'rules' ? { type, onLoss: { op: 'same' }, onWin: { op: 'same' }, resetAfterWins: 0, resetAfterLosses: 0 } : type === 'labouchere' ? { type, line: [1, 2, 3, 4] } : type === 'sequence' ? { type, steps: [1, 3, 2, 6] } : { type })}
          options={[['rules', 'My own rules'], ['fibonacci', 'Fibonacci steps'], ['labouchere', 'Labouchère line'], ['sequence', 'Steps after each win'], ['grind', "Oscar's Grind"]]} />
        {p.type === 'rules' && <>
          <StepField label="After a loss" value={p.onLoss} set={onLoss => prog({ ...p, onLoss })} sign={1} />
          <StepField label="After a win" value={p.onWin} set={onWin => prog({ ...p, onWin })} sign={-1} />
          <div className="grid grid-cols-2 items-end gap-3">
            <Num label="Reset after wins" value={p.resetAfterWins} set={n => prog({ ...p, resetAfterWins: n })} min={0} max={100} step={1} />
            <Num label="Reset after losses" value={p.resetAfterLosses} set={n => prog({ ...p, resetAfterLosses: n })} min={0} max={100} step={1} />
          </div>
          <p className="text-[15px] text-soft">Resets count wins or losses in a row. 0 means never. The bet never drops below your opening bet.</p>
        </>}
        {p.type === 'labouchere' && <Line line={p.line} set={line => prog({ type: 'labouchere', line })} />}
        {p.type === 'sequence' && <Line label="Your steps, in opening bets" line={p.steps} set={steps => prog({ type: 'sequence', steps })} />}
      </Group>
      <Group title="When to stop" now={[s.stopWinPct && `up ${s.stopWinPct}%`, s.stopLossPct && `down ${s.stopLossPct}%`].filter(Boolean).join(' or ') || 'Play every spin'}>
        <div className="grid grid-cols-2 items-end gap-3">
          <Num label="Leave when up (%)" value={s.stopWinPct} set={stopWinPct => set({ ...s, stopWinPct })} min={0} max={1000} />
          <Num label="Leave when down (%)" value={s.stopLossPct} set={stopLossPct => set({ ...s, stopLossPct })} min={0} max={100} />
        </div>
        <p className="text-[15px] text-soft">Percentages of your starting bankroll. 0 means never.</p>
        <Num label="Table limit ($)" value={limit} set={setLimit} min={1} max={1e6} />
      </Group>
    </>
  )
}

/** A slider with a box beside it for an exact number. */
function Slide({ label, unit, value, set, min, max, step, limit, whole }: { label: string; unit?: '$' | '%'; value: number; set: (n: number) => void; min: number; max: number; step: number; limit: [number, number]; whole?: boolean }) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    setText(t => (t !== '' && Number(t) === value ? t : String(value)))
  }, [value])
  const ok = (t: string) => t !== '' && Number(t) >= limit[0] && Number(t) <= limit[1] && (!whole || Number.isInteger(Number(t)))
  const top = Math.max(max, value)
  return (
    <div className="slide">
      <span>{label}</span>
      <span className="exact">{unit === '$' && '$'}<input type="number" inputMode="decimal" aria-label={label + ', exact'} aria-invalid={!ok(text)} step="any" value={text}
        onChange={e => { setText(e.target.value); if (ok(e.target.value)) set(Number(e.target.value)) }} onBlur={() => !ok(text) && setText(String(value))} />{unit === '%' && '%'}</span>
      <input type="range" aria-label={label} min={min} max={top} step={step} value={value} onChange={e => set(Number(e.target.value))}
        style={{ '--fill': ((Math.max(value, min) - min) / (top - min)) * 100 + '%' } as CSSProperties} />
    </div>
  )
}

const WHEELS: [Settings['wheel'], string, string][] = [['european', 'European', '2.70% edge'], ['french', 'French', 'half back on 0'], ['american', 'American', '5.26% edge']]

function Night({ d, set }: { d: Draft; set: (d: Partial<Draft>) => void }) {
  const o = d.settings, stake = d.strategy.stake
  const change = (x: Partial<Settings>) => set({ settings: { ...o, ...x } })
  return (
    <div className="night">
      <Slide label="Bankroll" unit="$" value={o.bankroll} min={100} max={5000} step={100} limit={[10, 1e6]} set={bankroll => change({ bankroll, openingBet: Math.min(o.openingBet, bankroll) })} />
      {stake.type === 'fixed'
        ? <Slide label="Opening bet" unit="$" value={o.openingBet} min={1} max={100} step={1} limit={[1, 1e5]} set={n => { const openingBet = Math.min(n, o.bankroll); change({ openingBet, tableLimit: Math.max(o.tableLimit, openingBet) }) }} />
        : <Slide label="Opening bet, of bankroll" unit="%" value={stake.pct} min={0.5} max={25} step={0.5} limit={[0.1, 100]} set={pct => set({ strategy: { ...d.strategy, stake: { type: 'percent', pct } } })} />}
      <Slide label="Spins" value={o.spins} min={20} max={500} step={10} limit={[10, 1000]} whole set={spins => change({ spins })} />
      <div className="wheels" role="group" aria-label="Wheel">
        {WHEELS.map(([key, name, edge]) => <button type="button" key={key} aria-pressed={o.wheel === key} onClick={() => change({ wheel: key })}><b>{name}</b>{edge}</button>)}
      </div>
    </div>
  )
}

export function Lab({ user, id, from, share }: { user: User | null | undefined; id?: number; from: string | null; share: string | null }) {
  const [classics, setClassics] = useState<Builtin[]>([])
  const [draft, setDraft] = useState<Draft>()
  const [saved, setSaved] = useState<Saved>()
  const [base, setBase] = useState<Builtin>()
  const [report, setReport] = useState<{ report: Report; settings: Settings }>()
  const [error, setError] = useState('')
  const [fatal, setFatal] = useState('')
  const [notice, setNotice] = useState('')
  const [run, setRun] = useState(0)
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState('')
  const [confirming, setConfirming] = useState(false)
  // Changes when a different strategy is loaded, so that text fields start afresh.
  const [form, setForm] = useState(0)

  const start = (b: Builtin) => {
    setBase(b)
    setDraft(d => ({ name: d && !classicName(d.name) && !classicName(d.name.replace(/^My /, '')) ? d.name : b.name, notes: d?.notes ?? '', strategy: structuredClone(b.strategy), settings: d?.settings ?? { ...STANDARD, ...plan(getMoney()) } }))
    setForm(f => f + 1)
  }
  const classicName = (n: string) => classics.some(c => c.name === n)

  useEffect(() => {
    let live = true
    const load = async () => {
      const list = await getBuiltins()
      if (!live) return
      setClassics(list)
      if (id !== undefined) {
        const s = await api<Saved>('/strategies/' + id)
        if (live) { setSaved(s); setDraft(s) }
        return
      }
      if (share) {
        const d = await readShare(share)
        if (live) setDraft(d)
        return
      }
      let kept: Draft | null = null
      try {
        if (from === 'draft' || from === 'play') kept = JSON.parse(sessionStorage.getItem(from === 'play' ? PLAY : DRAFT) ?? 'null')
      } catch { /* storage is optional */ }
      if (kept) setDraft(kept)
      else start(list.find(b => b.key === (from === 'build' ? 'flat' : from ?? 'martingale')) ?? list[0])
    }
    load().catch(e => live && setFatal(message(e)))
    return () => { live = false }
  }, [])

  useEffect(() => {
    if (!draft) return
    const stop = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const { strategy, settings } = draft
        const o = strategy.stake.type === 'percent' ? { ...settings, openingBet: Math.min(settings.openingBet, settings.bankroll, settings.tableLimit) } : settings
        setReport({ report: await api<Report>('/simulate', 'POST', { strategy, settings: o }, stop.signal), settings })
        setError('')
      } catch (e) {
        if (!stop.signal.aborted) setError(message(e))
      }
    }, 300)
    return () => { clearTimeout(timer); stop.abort() }
  }, [draft?.strategy, draft?.settings, run])

  if (fatal) return <section className="band white"><h1>Couldn't open the lab</h1><p className="mt-3 text-lg text-soft">{fatal}</p></section>
  if (!draft) return <section className="band white"><p className="mt-3 text-lg text-soft">Loading the lab…</p></section>

  const own = !!saved && saved.author === user?.username
  const key = (d: Draft) => JSON.stringify([d.name, d.notes, d.strategy, d.settings])
  const dirty = !saved || key(saved) !== key(draft)
  const untouched = base && JSON.stringify(base.strategy) === JSON.stringify(draft.strategy)
  const edit = (d: Partial<Draft>) => { setDraft({ ...draft, ...(d.strategy && classicName(draft.name) && { name: 'My ' + draft.name }), ...d }); setNotice(''); setLink('') }

  const act = async (work: () => Promise<void>) => {
    setBusy(true)
    setNotice('')
    try { await work(); setError('') } catch (e) { setError(message(e)) }
    setBusy(false)
  }
  const keepDraft = () => {
    try { sessionStorage.setItem(DRAFT, JSON.stringify(draft)) } catch { /* storage is optional */ }
    go('/account?next=' + encodeURIComponent('/lab?from=draft'))
  }
  const body = () => ({ name: draft.name, notes: draft.notes, strategy: draft.strategy, settings: draft.settings })
  const saveNew = () => act(async () => {
    const s = await api<Saved>('/strategies', 'POST', body())
    try { sessionStorage.removeItem(DRAFT) } catch { /* storage is optional */ }
    go('/s/' + s.id)
  })
  const saveOver = () => act(async () => {
    const s = await api<Saved>('/strategies/' + saved!.id, 'PUT', body())
    setSaved(s); setDraft(s); setNotice('Changes saved.')
  })
  const publish = (published: boolean) => act(async () => {
    setSaved(await api<Saved>(`/strategies/${saved!.id}/published`, 'PUT', { published }))
    setNotice(published ? 'Published. Anyone with the link can open it, and it appears in Community.' : 'Private again. Only you can open it.')
  })
  const copyLink = async () => {
    const url = shareUrl(draft)
    try {
      await navigator.clipboard.writeText(url)
      setNotice('Share link copied.')
    } catch {
      setLink(url)
    }
  }
  const play = () => {
    if (saved && !dirty) return go('/?play=s' + saved.id)
    if (untouched && JSON.stringify(draft.settings) === JSON.stringify({ ...STANDARD, ...plan(getMoney()) })) return go('/?play=' + base!.key)
    try {
      sessionStorage.setItem(PLAY, JSON.stringify(body()))
      go('/?play=draft')
    } catch {
      setError("This browser isn't letting the site remember your strategy. Save it first, then play it from Saved.")
    }
  }
  const remove = () => act(async () => { await api('/strategies/' + saved!.id, 'DELETE'); go('/mine') })

  return (
    <section className="band white lab">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2>{saved ? saved.name : (share && draft.name) || 'What would 2,000 sessions do?'}</h2><Link className="btn" to="/mine">Saved strategies</Link></div>
      <p className="mt-3 text-lg text-soft">{share ? 'Someone shared this strategy with you. Change anything you like, then save your own copy.' : saved && STATIC ? 'Saved in this browser.' : saved
        ? <>By <Link to={'/u/' + saved.author}>{saved.author}</Link>. {own ? (saved.published ? 'Published.' : 'Private.') : 'Change anything you like, then save your own copy.'}</>
        : 'Pick a system, then change the money, the bet or the rules.'}</p>
      {(saved ? !own && saved.notes : share && draft.notes) && <p className="mt-3.5 whitespace-pre-wrap">{draft.notes}</p>}
      {!saved && !share && <div className="mt-5"><Strategies list={classics} value={untouched ? base!.key : 'own'} label={untouched ? base!.name : 'Your rules'} pick={k => start(classics.find(b => b.key === k)!)} /></div>}
      <div className="mt-5 grid items-start gap-8 min-[901px]:grid-cols-[380px_minmax(0,1fr)] xl:gap-14">
        <form onSubmit={e => { e.preventDefault(); setRun(run + 1) }}>
          {untouched && <div className="text-[17px]"><p>{base!.how}</p><p className="mt-1.5 text-soft">For example: {base!.example}</p></div>}
          <Night d={draft} set={edit} />
          <button type="button" className="go" disabled={!!error} onClick={play}>Play it with a coach</button>
          <h2 className="mt-2.5 text-xl">Change the rules</h2>
          <div key={form} className="fields">
            <Rules open={from === 'build'} s={draft.strategy} american={draft.settings.wheel === 'american'} set={strategy => edit({ strategy })}
              limit={draft.settings.tableLimit} setLimit={tableLimit => edit({ settings: { ...draft.settings, tableLimit } })} />
          </div>
          <button>Deal 2,000 new sessions</button>
          <Group open={!!saved || !!share || !untouched} title={STATIC ? 'Save and share' : own ? 'Save and publish' : 'Save to your profile'}>
            <label>Name<input value={draft.name} maxLength={60} onChange={e => edit({ name: e.target.value })} /></label>
            <label>Notes<textarea value={draft.notes} maxLength={600} rows={3} onChange={e => edit({ notes: e.target.value })} /></label>
            {!user ? <button type="button" className="go" disabled={user === undefined} onClick={keepDraft}>Sign in to save</button> : <div className="flex flex-wrap gap-2.5">
              {own && <button type="button" className="go" disabled={busy || !dirty} onClick={saveOver}>{dirty ? 'Save changes' : 'Saved'}</button>}
              <button type="button" className={own ? '' : 'go'} disabled={busy} onClick={saveNew}>{saved ? 'Save as a copy' : 'Save strategy'}</button>
              {STATIC && <button type="button" onClick={copyLink}>Copy share link</button>}
              {own && !STATIC && <button type="button" disabled={busy || (dirty && !saved.published)} onClick={() => publish(!saved.published)}>{saved.published ? 'Unpublish' : 'Publish'}</button>}
              {own && !confirming && <button type="button" disabled={busy} onClick={() => setConfirming(true)}>Delete</button>}
            </div>}
            {STATIC && <p className="text-[15px] text-soft">Strategies are saved in this browser only. A share link lets anyone open a copy of this one.</p>}
            {link && <label>Share link<input readOnly value={link} onFocus={e => e.target.select()} /></label>}
            {own && !STATIC && dirty && !saved.published && <p className="text-[15px] text-soft">Save your changes before publishing.</p>}
            {own && saved.published && dirty && <p className="text-[15px] text-soft">Saving also updates the published version.</p>}
            {confirming && <div className="grid gap-2"><p>Delete this strategy for good?</p><div className="flex flex-wrap gap-2.5"><button type="button" className="go" disabled={busy} onClick={remove}>Delete strategy</button><button type="button" onClick={() => setConfirming(false)}>Keep it</button></div></div>}
            {notice && <p role="status">{notice}</p>}
          </Group>
        </form>
        {report && <div className="mini" aria-hidden="true"><span><b>{pct(report.report.stats.ahead)}</b> ahead</span><span><b>{pct(report.report.stats.behind)}</b> behind</span><span><b>{pct(report.report.stats.broke)}</b> broke</span></div>}
        <div className="results grid content-start gap-4.5">
          {error && <p className="rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
          {report ? <Results report={report.report} settings={report.settings} name={draft.name || 'Your strategy'} hideKey={untouched ? base!.key : undefined} /> : !error && <p className="mt-3 text-lg text-soft">Playing 2,000 sessions…</p>}
        </div>
      </div>
    </section>
  )
}
