import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as Key, type PointerEvent as Press } from 'react'
import { api, coverText, getBuiltins, message, moveText, pct, STANDARD, type Advice, type Builtin, type Draft, type Report, type Saved, type Settings } from './api'
import { between, flip, loadBets, MOST_SAVED, neighbours, saveBets, type Chip, type Spread } from './bets'
import { PLAY } from './Lab'
import { getMoney, plan, tray } from './money'
import { Head } from './Head'
import { Gist, Outcomes, type Bet } from './Outcomes'
import { Customise, setPref, usePrefs } from './prefs'
import { go, Link } from './router'
import { ballSound, chipSound } from './sound'
import { Strategies, type Sample } from './Strategies'
import { canon, inside } from './table'
import { Broke, getWallet, money, Line, settleMany, StartWith, useWallet } from './wallet'
import { colour, isRed, order, Wheel } from './Wheel'

type Spot = { id: string; label: string; name: string; covers: string[]; pays: number; kind: string; place: CSSProperties }
/** A strategy being played with the coach. */
type Lesson = { own?: number; name: string; how: string; strategy: Draft['strategy']; settings: Settings }

const LESSON_SPINS = 10
const TIMES = [1, 10, 50, 100, 500]
/** How far one press can grow or shrink every bet. */
const FACTORS = [2, 3, 4, 5, 10]
/** What happened over many spins in one go. */
type Batch = { asked: number; played: number; net: number; won: number; top: number; high: number; low: number; points: number[]; start: number; done?: string }
const nums = (f: (n: number) => boolean) => Array.from({ length: 36 }, (_, i) => i + 1).filter(f).map(String)

/** Every place to put a chip. --c/--r place it on the wide table, --mc on the upright phone table. */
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
    list.push(spot('col' + (i + 1), '2 to 1', w + ' column', nums(n => (n - 1) % 3 === i), at(14, 1, 5 - i * 2, 2, 3 + i * 2)))
    list.push(spot('dozen' + (i + 1), `${i * 12 + 1} to ${i * 12 + 12}`, w + ' dozen', nums(n => Math.ceil(n / 12) === i + 1), at(2 + i * 4, 4, 7, 1, 2), 'wide'))
  })
  const outside: [string, string, string, (n: number) => boolean][] = [
    ['low', '1 to 18', 'Low numbers', n => n <= 18], ['even', 'Even', 'Even', n => n % 2 === 0], ['red', 'Red', 'Red', n => isRed(String(n))],
    ['black', 'Black', 'Black', n => !isRed(String(n))], ['odd', 'Odd', 'Odd', n => n % 2 === 1], ['high', '19 to 36', 'High numbers', n => n > 18],
  ]
  outside.forEach(([id, label, name, f], i) => list.push(spot(id, label, name, nums(f), at(2 + i * 2, 2, 8, 1, 1), 'wide ' + (id === 'red' || id === 'black' ? id : ''))))
  // Splits, streets, corners and six lines sit on the lines between numbers.
  const line = (id: string, name: string, covers: string[], pays: number, base: number, u: number, v: number, tight?: boolean) =>
    list.push({ id, label: '', name, covers, pays, kind: tight ? 'line tight' : 'line', place: { ...byNumber(base), '--u': u, '--v': v } as CSSProperties })
  const byNumber = (n: number) => list.find(s => s.id === 'n' + n)!.place
  inside(american).forEach(b => line(b.id, b.name, b.numbers, 36 / b.numbers.length - 1, b.base, b.u, b.v, b.tight))
  if (american) {
    line('first5', 'First five', ['0', '00', '1', '2', '3'], 6, 1, 0, 0)
    list.push({ id: 'n0-00', label: '', name: 'Split 0 and 00', covers: ['0', '00'], pays: 17, kind: 'line', place: { ...list[1].place, '--u': 0.5, '--v': 1 } as CSSProperties })
  }
  return list
}

/** Ready-made bets, sized to the player's money. */
const tries = (bankroll: number): [string, Chip[]][] => {
  const { small, large } = tray(bankroll)
  const each = (...ids: string[]) => ids.map(id => ({ id, amount: small }))
  return [
    ['Red', [{ id: 'red', amount: large }]],
    ['Lucky 17', [{ id: 'n17', amount: small }]],
    ['Split', [{ id: 'n17-20', amount: small }]],
    ['Corner', [{ id: 'n22-23-25-26', amount: small }]],
    ['Six line', [{ id: 'n13-14-15-16-17-18', amount: small }]],
    ['Two dozens', each('dozen1', 'dozen2')],
    ['Two columns', each('col1', 'col2')],
    ['Red and four black numbers', [{ id: 'red', amount: large }, ...each('n8', 'n17', 'n26', 'n35')]],
  ]
}
const opener = (): Chip[] => {
  const { small, large } = tray(getMoney())
  return small + large <= getWallet().balance ? [{ id: 'red', amount: large }, { id: 'n17', amount: small }] : []
}
/** The fewest dollars that divide into a strategy's bets with no cents left over. */
const whole = (legs: Draft['strategy']['legs']) => {
  for (let t = 1; t <= 100; t++) if (legs.every(l => Math.abs(l.share * t / 100 - Math.round(l.share * t / 100)) < 1e-6)) return t
  return 20
}
/** Sizes a lesson to the wallet. A split bet opens at an amount that divides into whole dollars. */
const fund = (l: Lesson, own?: number): Lesson => {
  const bankroll = Math.max(10, Math.floor(getWallet().balance)), p = plan(bankroll), unit = whole(l.strategy.legs)
  const suits = l.strategy.legs.length > 1 ? unit * Math.max(1, Math.round((p.openingBet * 2) / unit)) : p.openingBet
  // A saved strategy keeps its own opening bet while the wallet can carry it.
  const openingBet = Math.min(bankroll, own && own * 5 <= bankroll ? Math.round(own) : suits)
  return { ...l, own, settings: { ...l.settings, bankroll, openingBet, tableLimit: own === openingBet ? Math.max(l.settings.tableLimit, openingBet) : Math.max(p.tableLimit, openingBet) } }
}
const EMPTY = { spins: 0, net: 0, cost: 0, top: 0 }
const sums = (chips: Chip[]) => {
  const m = new Map<string, number>()
  chips.forEach(c => m.set(c.id, (m.get(c.id) ?? 0) + c.amount))
  return m
}
const same = (a: Map<string, number>, b: Map<string, number>) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v)
/** Whether a table takes every bet a lesson uses. */
const fits = (l: Lesson, american: boolean) => {
  const ids = new Set(spots(american).map(s => s.id))
  return l.strategy.legs.every(x => ids.has(canon(x.cover)))
}

async function loadLesson(play: string, classics: Builtin[]): Promise<Lesson> {
  const classic = classics.find(b => b.key === play)
  if (classic) return fund({ name: classic.name, how: classic.how, strategy: classic.strategy, settings: STANDARD })
  const draft = play === 'draft'
    ? (JSON.parse(sessionStorage.getItem(PLAY) ?? 'null') as Draft | null)
    : await api<Saved>('/strategies/' + Number(play.slice(1)))
  if (!draft) throw new Error('That strategy is no longer here. Pick another one or build your own.')
  return fund({ name: draft.name, how: `Bet on ${coverText(draft.strategy)}. ${moveText(draft.strategy)}.`, strategy: draft.strategy, settings: draft.settings }, draft.settings.openingBet)
}

export function Practice({ play }: { play: string | null }) {
  const prefs = usePrefs()
  const auto = prefs.auto
  const wallet = useWallet(), cash = wallet.start
  const [american, setAmerican] = useState(false)
  const [chips, setChips] = useState<Chip[]>(opener)
  const [last, setLast] = useState<Chip[]>([])
  const [value, setValue] = useState(() => tray(getMoney()).small)
  const [focus, setFocus] = useState('')
  const [turn, setTurn] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [result, setResult] = useState<{ pocket: string; net: number }>()
  // Where the ball landed, and what each winning bet paid. The number stays marked until the next spin.
  const [landed, setLanded] = useState<{ pocket: string; paid: Map<string, number>; one: boolean }>()
  const [past, setPast] = useState<string[]>([])
  const [tally, setTally] = useState(EMPTY)
  const [classics, setClassics] = useState<Builtin[]>([])
  const [saved, setSaved] = useState<Saved[]>([])
  const [lesson, setLesson] = useState<Lesson>()
  const [rounds, setRounds] = useState<string[]>([])
  const [advice, setAdvice] = useState<Advice>()
  const [odds, setOdds] = useState<{ short: number; long: number }>()
  const [times, setTimes] = useState(1)
  const [batch, setBatch] = useState<Batch>()
  const [factor, setFactor] = useState(2)
  const [undo, setUndo] = useState<Chip[][]>([])
  const [mine, setMine] = useState(loadBets)
  const [open, setOpen] = useState<'' | 'results' | 'tools'>('')
  const [spread, setSpread] = useState<Spread>(0)
  const [first, setFirst] = useState('') // The first of two numbers, while a between bet waits for the second.
  const [carryOn, setCarryOn] = useState(false)
  const [error, setError] = useState('')
  const timer = useRef(0)
  const land = useRef<() => void>(undefined) // Ends the spin in progress.
  const [skipped, setSkipped] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ amount: number; from?: string; over?: string }>()
  const ghost = useRef<HTMLDivElement>(null)
  const dragged = useRef(false)
  const stopDrag = useRef(() => {})
  const press = useRef(false)
  const sample = useRef<Chip[]>(undefined) // A sample bet to put down once free play opens.

  const fresh = (next: Chip[]) => {
    clearTimeout(timer.current)
    land.current = undefined
    setSpinning(false)
    setChips(next)
    setUndo([])
    setFirst('')
    setLast([])
    setResult(undefined)
    setLanded(undefined)
    setPast([])
    setRounds([])
    setAdvice(undefined)
    setTally(EMPTY)
    setCarryOn(false)
    setBatch(undefined)
    setFocus('')
  }

  useEffect(() => {
    api<Saved[]>('/strategies').then(setSaved, () => {}) // Signed-out visitors have none.
    // Leaving mid-spin still counts the spin.
    return () => { land.current?.(); stopDrag.current() }
  }, [])

  useEffect(() => {
    let live = true
    const load = async () => {
      const list = await getBuiltins()
      if (!live) return
      setClassics(list)
      setError('')
      const next = play ? await loadLesson(play, list) : undefined
      if (!live || (!next && !lesson)) return
      setLesson(next)
      fresh(next ? [] : sample.current ?? opener())
      if (sample.current) setFocus(sample.current[0].id)
      sample.current = undefined
      setAmerican(next ? next.settings.wheel === 'american' : false)
      setTurn(0)
    }
    load().catch(e => live && setError(message(e)))
    return () => { live = false }
  }, [play])

  // The engine replays the spins so far and says what the strategy bets next.
  useEffect(() => {
    if (!lesson) return
    const stop = new AbortController()
    const settings = { ...lesson.settings, wheel: american ? 'american' : 'european' }
    api<Advice>('/coach', 'POST', { strategy: lesson.strategy, settings, pockets: rounds.map(p => (p === '00' ? 37 : Number(p))) }, stop.signal)
      .then(setAdvice, e => { if (!stop.signal.aborted) setError(message(e)) })
    return () => stop.abort()
  }, [lesson, rounds, american])

  // How often this strategy finishes ahead after the lesson, and after a full session.
  useEffect(() => {
    setOdds(undefined)
    if (!lesson) return
    const stop = new AbortController()
    const ahead = (spins: number) =>
      api<Report>('/simulate', 'POST', { strategy: lesson.strategy, settings: { ...lesson.settings, wheel: american ? 'american' : 'european', spins } }, stop.signal).then(r => r.stats.ahead)
    Promise.all([ahead(LESSON_SPINS), ahead(200)]).then(([short, long]) => setOdds({ short, long }), () => {}) // The lesson works without it.
    return () => stop.abort()
  }, [lesson, american])

  const table = useMemo(() => spots(american), [american])
  const byId = useMemo(() => new Map(table.map(s => [s.id, s])), [table])
  const pockets = order(american).length
  const placed = sums(chips)
  const staked = chips.reduce((a, c) => a + c.amount, 0)
  const balance = wallet.balance - staked
  const seen = byId.get(focus) ?? byId.get('red')!
  const isNumber = (id: string) => /^n\d+$/.test(id)
  /** The pockets one tap on a number bets on. */
  const reach = (id: string): string[] => {
    const to = byId.get(id)!.covers[0], from = first && byId.get(first)?.covers[0]
    return typeof spread === 'number' ? neighbours(to, order(american), spread) : from ? between(from, to, order(american), spread) : [to]
  }
  const spreading = spread !== 0 && !lesson
  const preview = spreading && isNumber(focus) ? reach(focus) : undefined
  const covered = new Set(chips.flatMap(c => byId.get(c.id)?.covers ?? []))

  const ready = lesson && advice?.spin === rounds.length + 1 ? advice : undefined
  const orders: Chip[] = ready && !ready.done ? ready.bets.map(b => ({ id: canon(b.cover), amount: b.amount })) : []
  const target = sums(orders)
  const matches = !lesson || (orders.length > 0 && same(placed, target))
  const broke = wallet.balance < 1 && !spinning
  const review = !!batch || (!!lesson && !spinning && ((rounds.length >= LESSON_SPINS && !carryOn) || !!ready?.done))
  const over = lesson && [...placed].find(([id, n]) => n > (target.get(id) ?? 0))

  // Share of pockets where the bet on the table, or the one the coach asks for, makes a profit.
  const bet = chips.length ? chips : orders
  const cost = bet.reduce((a, c) => a + c.amount, 0)
  const wins = order(american).filter(p => bet.reduce((a, c) => a + (byId.get(c.id)?.covers.includes(p) ? c.amount * (byId.get(c.id)!.pays + 1) : 0), 0) > cost + 1e-9).length

  useEffect(() => {
    if (auto && ready && !ready.done && !spinning) setChips(orders)
  }, [auto, ready, spinning])

  /** Changes the bets on the table in a way Undo can take back. */
  const edit = (next: Chip[]) => {
    if (next.length) chipSound()
    setUndo(u => [...u, chips].slice(-50))
    setChips(next)
    if (!lesson) setResult(undefined)
  }
  const place = (id: string, amount = value) => {
    if (spinning || review) return
    setFocus(id)
    if (!lesson) setResult(undefined)
    if (spreading && isNumber(id)) {
      if (typeof spread === 'string' && !first) return setFirst(id)
      const list = reach(id)
      if (list.length * amount > balance) return
      // The tapped number goes last, so it stays the selected bet.
      edit([...chips, ...list.map(n => 'n' + n).filter(n => n !== id).concat(id).map(n => ({ id: n, amount }))])
      return setFirst('')
    }
    if (amount <= balance) edit([...chips, { id, amount }])
  }
  const clear = (id: string) => {
    if (!spinning) edit(chips.filter(c => c.id !== id))
  }
  /** Takes back the newest chip on one spot. */
  const takeOne = (id: string) => {
    const i = chips.findLastIndex(c => c.id === id)
    if (!spinning && i >= 0) edit(chips.filter((_, j) => j !== i))
  }
  /** Sets the whole amount on one spot. */
  const resize = (id: string, amount: number) => {
    const now = placed.get(id) ?? 0
    if (spinning || review || amount - now > balance) return
    setFocus(id)
    edit(amount < 1 ? chips.filter(c => c.id !== id) : [...chips.filter(c => c.id !== id), { id, amount }])
  }
  /** Every bet on the table, grown or shrunk. Chips on one spot count together, so rounding to whole dollars happens once. */
  const scaled = (by: number): Chip[] => [...placed].map(([id, n]) => ({ id, amount: Math.max(1, Math.round(n * by)) }))
  const grown = scaled(factor), shrunk = scaled(1 / factor)
  const flipped = flip(placed)
  const nameOf = (id: string) => (/^n\d+$/.test(id) ? byId.get(id)!.label : byId.get(id)!.name)
  const titleOf = (b: Chip[]) => b.slice(0, 2).map(c => nameOf(c.id)).join(' + ') + (b.length > 2 ? ` + ${b.length - 2} more` : '')
  const keepBets = (next: Chip[][]) => { setMine(next); saveBets(next) }
  const totalOf = (b: Chip[]) => b.reduce((a, c) => a + c.amount, 0)
  const drop = (to: string | undefined, amount: number, from?: string) => {
    if (!from) return void (to && place(to, amount))
    if (!to) clear(from)
    else if (to !== from) { edit(chips.map(c => (c.id === from ? { ...c, id: to } : c))); setFocus(to) }
  }
  const dropRef = useRef(drop)
  dropRef.current = drop

  /** Starts dragging a chip from the tray, or the chips on a spot. A press that doesn't move stays a tap. */
  const grab = (e: Press<HTMLElement>, amount: number, from?: string) => {
    if (spinning || review || e.button || (!from && amount > balance)) return
    const x0 = e.clientX, y0 = e.clientY, id = e.pointerId
    let x = x0, y = y0, moving = false, over: string | undefined, frame = 0
    const look = () => {
      if (ghost.current) ghost.current.style.transform = `translate(${x}px, ${y}px)`
      const next = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-spot]')?.dataset.spot
      if (next !== over) {
        over = next
        setDrag({ amount, from, over })
        if (over) setFocus(over)
      }
    }
    // Near the top or bottom of the screen, scroll so that every spot can be reached.
    const scroll = () => {
      const by = y < 70 ? -9 : y > innerHeight - 70 && y > y0 ? 9 : 0
      if (by) { scrollBy(0, by); look() }
      frame = requestAnimationFrame(scroll)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      x = e.clientX
      y = e.clientY
      if (!moving && Math.hypot(x - x0, y - y0) > 6) {
        moving = dragged.current = true
        setDrag({ amount, from })
        frame = requestAnimationFrame(scroll)
      }
      if (moving) look()
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      stop()
      if (moving && e.type === 'pointerup') dropRef.current(over, amount, from)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
      setDrag(undefined)
      // The browser sends a click after a drag ends on the same spot. Ignore that one.
      setTimeout(() => { dragged.current = false })
    }
    stopDrag.current = stop
    addEventListener('pointermove', move)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  }
  /** The house edge on these chips, in dollars. */
  const edgeOf = (list: Chip[]) => list.reduce((a, c) => a + c.amount * (1 - (byId.get(c.id)!.covers.length * (byId.get(c.id)!.pays + 1)) / pockets), 0)
  const resultOf = (list: Chip[], pocket: string) => Math.round(list.reduce((a, c) => a + (byId.get(c.id)!.covers.includes(pocket) ? c.amount * (byId.get(c.id)!.pays + 1) : 0) - c.amount, 0))

  const spin = async () => {
    if (spinning || !chips.length || !matches) return
    const numbers = order(american)
    const drawn = Array.from({ length: times }, () => numbers[Math.floor(Math.random() * pockets)])
    setSpinning(true)
    setSkipped(false)
    setBatch(undefined)
    setResult(undefined)
    setLanded(undefined)
    // Work out every spin first. A strategy changes its bets as it goes, so the engine plays it.
    let turns: { stake: number; net: number }[] = [], done: string | undefined
    if (lesson && times > 1) {
      try {
        const settings = { ...lesson.settings, wheel: american ? 'american' : 'european' }
        const all = [...rounds, ...drawn].map(p => (p === '00' ? 37 : Number(p)))
        const run = await api<{ turns: typeof turns; done: string | null }>('/run', 'POST', { strategy: lesson.strategy, settings, pockets: all, from: rounds.length })
        turns = run.turns
        done = run.done ?? undefined
      } catch (e) {
        setError(message(e))
        setSpinning(false)
        return
      }
    } else {
      let left = wallet.balance
      for (const p of drawn) {
        if (left < staked) { done = `The next bet is ${money(staked)}, but only ${money(left)} is left.`; break }
        const net = resultOf(chips, p)
        turns.push({ stake: staked, net })
        left += net
      }
    }
    const played = drawn.slice(0, turns.length), pocket = played[played.length - 1]
    setTurn(t => Math.ceil(t / 360) * 360 + 1080 - (numbers.indexOf(pocket) * 360) / pockets)
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    // On a phone the wheel sits above the table, so bring it into view.
    if (matchMedia('(max-width: 900px)').matches) top.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' })
    const hush = ballSound(still ? 0 : times > 1 ? 1.7 : 4)
    land.current = () => {
      clearTimeout(timer.current)
      hush()
      land.current = undefined
      const nets = turns.map(t => t.net), total = nets.reduce((a, n) => a + n, 0), bet = turns.reduce((a, t) => a + t.stake, 0)
      const cost = (edgeOf(chips) / staked) * bet, most = Math.max(...turns.map(t => t.stake))
      if (times > 1) {
        const points = [wallet.balance]
        nets.forEach(n => points.push(points[points.length - 1] + n))
        setBatch({ asked: times, played: turns.length, net: total, won: nets.filter(n => n > 0).length, top: most, high: Math.max(...points), low: Math.min(...points), points, start: wallet.balance, done })
        setCarryOn(true)
      }
      setTally(t => ({ spins: t.spins + turns.length, net: t.net + total, cost: t.cost + cost, top: Math.max(t.top, most) }))
      settleMany('roulette', nets)
      setResult({ pocket, net: total })
      // After a run of spins only the last number is marked, because the bets may have changed along the way.
      setLanded({ pocket, one: times === 1, paid: new Map(times > 1 ? [] : [...placed].flatMap(([id, n]) => { const s = byId.get(id)!; return s.covers.includes(pocket) ? [[id, n * s.pays] as const] : [] })) })
      setPast(h => [...played.slice(-6).reverse(), ...h].slice(0, 6))
      setLast(chips)
      setUndo([])
      setFirst('')
      // Free play keeps its chips after a run, or after every spin if the player asks.
      if ((times === 1 && !prefs.keep) || lesson || wallet.balance + total < staked) setChips([])
      setSpinning(false)
      if (lesson) setRounds(r => [...r, ...played])
    }
    timer.current = window.setTimeout(() => land.current?.(), still ? 0 : times > 1 ? 1700 : 4000)
  }
  const swap = (next: boolean) => {
    if (spinning || next === american) return
    setAmerican(next)
    setTurn(0)
    const ids = new Set(spots(next).map(s => s.id))
    fresh(lesson ? [] : chips.filter(c => ids.has(c.id)))
  }
  /** Begins the lesson again with what's in the wallet now. */
  const again = () => {
    fresh([])
    if (lesson) setLesson(fund(lesson, lesson.own))
  }
  // A new session can be started from the wallet, on any part of the page.
  const session = useRef(wallet)
  useEffect(() => {
    const before = session.current
    session.current = wallet
    if (wallet === before || wallet.rounds > 0) return
    setValue(tray(wallet.start).small)
    if (lesson) again()
    else fresh(opener())
  }, [wallet])
  const lastTotal = last.reduce((a, c) => a + c.amount, 0)
  const tokens = prefs.chips ?? tray(cash).chips
  // Keep a chip selected when the set changes.
  useEffect(() => {
    if (!tokens.includes(value)) setValue(tokens.includes(tray(cash).small) ? tray(cash).small : tokens[0])
  }, [tokens.join(), value])
  // Bets the player has hidden still show when the coach needs them or a chip is on them.
  const needs = (s: Spot) => placed.has(s.id) || !!lesson?.strategy.legs.some(l => canon(l.cover) === s.id)
  const isOutside = (s: Spot) => /^(dozen|col)\d|^(red|black|odd|even|low|high)$/.test(s.id)
  const outside = prefs.outside || table.some(s => isOutside(s) && needs(s))
  const shown = table.filter(s => (isOutside(s) ? outside : s.kind.startsWith('line') ? prefs.lines || needs(s) : true))
  const chosen = placed.has(focus) ? focus : chips[chips.length - 1]?.id
  // The selected bet: its size, and a way to take it off the table.
  const adjust = (
    <div className="adjust" role="group" aria-label="Selected bet">
      {prefs.adjust && <button disabled={!chosen || spinning} aria-label={`Decrease by $${value}`} onClick={() => resize(chosen!, placed.get(chosen!)! - value)}>−</button>}
      <span>{chosen ? <><b>{money(placed.get(chosen)!)}</b>{/^n\d+$/.test(chosen) ? 'on ' + byId.get(chosen)?.label : byId.get(chosen)?.name.split(' ').slice(0, 2).join(' ')}</> : 'No bet yet'}</span>
      {prefs.adjust && <button disabled={!chosen || spinning || value > balance} aria-label={`Increase by $${value}`} onClick={() => resize(chosen!, placed.get(chosen!)! + value)}>+</button>}
      <button className="bin" disabled={!chosen || spinning} aria-label={chosen ? `Remove the bet on ${byId.get(chosen)?.name}` : 'Remove bet'} title="Remove" onClick={() => clear(chosen!)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.2 10.5v5.5M13.8 10.5v5.5" /></svg></button>
    </div>
  )
  const priced: Bet[] = [...sums(bet)].flatMap(([id, amount]) => {
    const s = byId.get(id)
    return s ? [{ name: isNumber(id) ? s.label : s.name, covers: s.covers, pays: s.pays, amount }] : []
  })
  const show = (panel: 'results' | 'tools') => setOpen(open === panel ? '' : panel)

  // Play is empty for a moment while the table goes back to free play.
  const labUrl = !play ? '/lab' : play === 'draft' ? '/lab?from=play' : saved.some(s => 's' + s.id === play) ? '/s/' + play.slice(1) : '/lab?from=' + play
  const samples: Sample[] = tries(cash).map(([name, bet]) => {
    const total = totalOf(bet), hit = new Set(bet.flatMap(c => byId.get(c.id)?.covers ?? [])).size
    return { name, chips: bet, off: total > wallet.balance, about: `${money(total)}, covers ${hit} of ${pockets}` }
  })
  const lay = (bet: Chip[]) => {
    if (!play) { edit(bet); return setFocus(bet[0].id) }
    sample.current = bet
    go('/', true)
  }

  /** Arrow keys move to the nearest spot in that direction, including the lines between numbers. */
  const step = (e: Key<HTMLElement>) => {
    const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key]
    if (!way) return
    e.preventDefault()
    const middle = (el: Element) => { const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] }
    const [x, y] = middle(e.currentTarget)
    let best = Infinity, next: HTMLElement | undefined
    e.currentTarget.parentElement!.querySelectorAll<HTMLElement>('[data-spot]').forEach(el => {
      const [a, b] = middle(el), ahead = (a - x) * way[0] + (b - y) * way[1], aside = Math.abs((a - x) * way[1]) + Math.abs((b - y) * way[0])
      if (ahead > 3 && ahead + aside * 3 < best) { best = ahead + aside * 3; next = el }
    })
    next?.focus()
  }
  const cell = (s: Spot) => {
    const total = placed.get(s.id), want = target.get(s.id) ?? 0
    const asked = !spinning && want > (total ?? 0)
    const line = s.kind.startsWith('line')
    const winner = !!landed && s.id === 'n' + landed.pocket, paid = result && landed?.paid.get(s.id)
    const hot = line || (!lesson && result && !first) ? false
      : (!lesson || (focus && !review)) && s.covers.every(n => (preview ?? seen.covers).includes(n)) && s.covers.length <= (preview ?? seen.covers).length
    return (
      <button key={s.id} type="button" data-spot={s.id} tabIndex={line ? -1 : undefined} title={line ? s.name : undefined} className={`${s.kind} ${drag?.over === s.id ? 'over' : ''} ${(total && chosen === s.id) || first === s.id ? 'chosen' : ''} ${winner ? 'winner' : ''} ${paid ? 'paid' : ''} ${asked ? 'target' : hot ? 'hot' : ''}`} style={s.place}
        aria-label={`${s.name}, pays ${s.pays} to 1${winner ? ', the winning number' : ''}${paid ? `, won ${money(paid)}` : ''}${total ? `, ${money(total)} bet` : ''}${asked ? `, the coach asks for ${money(want)}` : ''}${total ? '. Press Delete to remove' : ''}`}
        onPointerDown={e => { press.current = e.pointerType !== 'mouse' && chosen !== s.id && !!(e.target as Element).closest('em:not(.ghost)') }}
        onClick={() => {
          // A finger on a chip that isn't selected selects it. Another tap adds to it.
          const select = press.current
          press.current = false
          if (dragged.current) return
          if (select && !(spreading && isNumber(s.id))) setFocus(s.id)
          else place(s.id)
        }}
        onContextMenu={e => { if (total) { e.preventDefault(); takeOne(s.id) } }}
        onKeyDown={e => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clear(s.id) } else step(e) }}
        onPointerEnter={e => e.pointerType === 'mouse' && !spinning && !drag && setFocus(s.id)} onFocus={() => !spinning && setFocus(s.id)}>
        {s.label}{total ? <em className={`${total > 999 ? 'long' : ''} ${drag?.from === s.id ? 'lifted' : ''}`} onPointerDown={e => grab(e, total, s.id)}>{total}</em> : asked && <em className={'ghost ' + (want > 999 ? 'long' : '')}>{want}</em>}{paid ? <strong>+{paid}</strong> : null}
      </button>
    )
  }
  const say = (b: Chip) => `${money(b.amount)} on ${/^n\d+$/.test(b.id) ? byId.get(b.id)?.label : byId.get(b.id)?.name.toLowerCase()}`
  const ball = result && landed?.one && <i style={{ background: colour(landed.pocket) }}>{landed.pocket}</i>
  const outcome = result && <b className={result.net > 0 ? 'won' : ''}>{result.net > 0 ? `You won ${money(result.net)}.` : result.net < 0 ? `You lost ${money(-result.net)}.` : 'You broke even.'}</b>

  return (
    <>
      <Head title="Roulette" home="/" test>
        <Strategies list={classics} saved={saved} value={play ?? ''} disabled={spinning} table={{ bets: samples, place: lay }}
          label={lesson && play ? lesson.name : play ? 'Your strategy' : 'Strategies and samples'}
          pick={key => go(key === 'build' ? '/lab?from=build' : key ? '/?play=' + key : '/', key !== 'build')} />
        <Customise suggested={tray(cash).chips} />
      </Head>
      {error && <p className="mt-3 rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
      <div className="relative mt-3 grid items-start gap-6 min-[901px]:grid-cols-[300px_minmax(0,1fr)] xl:gap-12">
        <div className={`spinner ${skipped ? 'skipped' : ''} relative grid sm:justify-items-center sm:gap-3.5`} ref={top}>
          <Wheel american={american} turn={turn} rolling={spinning} quick={times > 1} result={result?.pocket} />
          {result && result.net > 0 && <div className="burst" aria-hidden="true">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ '--a': i * 22.5 + 'deg', '--d': 130 + (i % 4) * 32 + 'px' } as CSSProperties} />)}</div>}
          <div className="choice flex" role="group" aria-label="Wheel type">
            <button title="One zero" aria-pressed={!american} disabled={spinning || (!!lesson && !fits(lesson, false))} onClick={() => swap(false)}>European</button>
            <button title="Zero and double zero, so every bet costs more" aria-pressed={american} disabled={spinning || (!!lesson && !fits(lesson, true))} onClick={() => swap(true)}>American</button>
          </div>
          <div className="past flex min-h-7.5 flex-wrap items-center gap-2 text-[15px] text-soft sm:justify-center">{past.map((n, i) => <i key={past.length - i} style={{ background: colour(n) }}>{n}</i>)}</div>
        </div>

        <div className="grid gap-3">
          <div className={review || broke ? '' : 'flex items-center justify-between gap-5'}>
          {broke && !batch ? <Broke /> : batch ? (
            <div className="lesson" role="status">
              <h2 className="text-[26px]">{batch.played} {batch.played === 1 ? 'spin' : 'spins'}{lesson ? ` of ${lesson.name}` : ''}: {batch.net > 0 ? `up ${money(batch.net)}` : batch.net < 0 ? `down ${money(batch.net)}` : 'level'}</h2>
              <Line points={batch.points} start={batch.start} />
              <div className="grid grid-cols-2 gap-3 text-[15px] leading-tight text-soft sm:grid-cols-4">
                {([[`${batch.won} of ${batch.played}`, 'spins won'], [money(batch.high), 'highest'], [money(batch.low), 'lowest'], [money(batch.top), 'biggest bet']] as const).map(([a, b]) => <div key={b}><b className="block text-[20px] text-ink">{a}</b>{b}</div>)}
              </div>
              {batch.done && <p>{batch.played < batch.asked && `Stopped after ${batch.played} of ${batch.asked}. `}{batch.done}</p>}
              <div className="flex flex-wrap gap-2.5">
                {!broke && <button className="go" onClick={() => setBatch(undefined)}>{ready?.done ? 'What now?' : 'Keep playing'}</button>}
                {broke && <StartWith id="run-start" label="Start again with" />}
                {lesson && <Link className="btn" to={labUrl}>Compare with 2,000 sessions</Link>}
              </div>
            </div>
          ) : review && lesson ? (
            <div className="lesson" role="status">
              <h2 className="text-[26px]">{ready?.done ? 'Time to stop' : `${LESSON_SPINS} spins of ${lesson.name} done`}</h2>
              <p>{outcome} {ready?.done}</p>
              <p>You're {tally.net > 0 ? `up ${money(tally.net)}` : tally.net < 0 ? `down ${money(-tally.net)}` : 'level'} after {tally.spins} spins, and your biggest bet was {money(tally.top)}. {odds ? `This strategy finishes ahead ${pct(odds.short)} of the time after ${LESSON_SPINS} spins and ${pct(odds.long)} after 200, on this wheel.` : 'A short run is mostly luck.'}</p>
              <div className="flex flex-wrap gap-2.5">
                {!ready?.done && <button className="go" data-key="space" onClick={() => setCarryOn(true)}>Keep playing</button>}
                <Link className={ready?.done ? 'btn go' : 'btn'} to={labUrl}>See 2,000 sessions</Link>
                <button onClick={again}>Start over</button>
              </div>
            </div>
          ) : lesson ? (
            <div className="tip" aria-live="polite">
              {spinning ? <><b>No more bets.</b> The ball is rolling.</>
                : !ready ? 'Working out your next bet…'
                : <>
                  {ball}{outcome} {!rounds.length && <span className="block text-soft">{lesson.how}</span>}
                  <b>Spin {ready.spin}{ready.spin <= LESSON_SPINS && ` of ${LESSON_SPINS}`}: {orders.length > 3 ? `${orders.length} bets, ${money(totalOf(orders))} in total` : `put ${orders.map(say).join(', ')}`}.</b> {over ? `That's more than the strategy bets on ${byId.get(over[0])?.name.toLowerCase()}. Tap Fix my bet to put it right.` : ready.why}
                </>}
            </div>
          ) : (
            <p className="tip" aria-live="polite">
              {drag?.from && !drag.over ? <><b>Let go to remove this chip.</b></>
                : !focus && !result && !spinning && !spreading ? <><b>Tap the table to place a chip, then spin.</b> Tap a line or corner to cover several numbers.</>
                : spinning ? <><b>No more bets.</b> The ball is rolling.</>
                : spreading && (first || !result) && (!isNumber(focus) || (typeof spread === 'string' && (!first || first === focus))) ? <><b>{typeof spread === 'number' ? 'Tap any number' : first ? 'Now tap the second number' : 'Tap the first number'}.</b> {typeof spread === 'number' ? `You'll bet ${money(value)} on it and on ${spread} each side of it on the wheel. Tap more numbers to add more.` : `You'll bet ${money(value)} on every number between the two, including both.`}</>
                : preview && (first || !result) ? <><b>{typeof spread === 'number' ? `${seen.label} and ${spread} each side` : `${byId.get(first)!.label} to ${seen.label}`}:</b> {preview.length > 12 ? `${preview.length} numbers` : preview.join(', ')}. {preview.length * value > balance ? `Needs ${money(preview.length * value)}, and you have ${money(balance)} left.` : `${money(value)} each, ${money(preview.length * value)} in total.`}</>
                : result ? <>{ball}{outcome} {chips.length ? 'Your bets are still on the table.' : 'Place new chips or repeat your last bet.'}</>
                : chips.length > 1 && focus === chips[chips.length - 1].id ? <><b>{money(staked)} on the table</b> covers {covered.size} of {pockets} pockets, and {wins === covered.size ? 'every one of them' : wins ? `${wins} of them` : 'none of them'} would leave you with a profit.</>
                : <><b>{seen.name}</b> covers {seen.covers.length} of {pockets} pockets, wins {((seen.covers.length / pockets) * 100).toFixed(1)}% of spins and pays {seen.pays} to 1.</>}
            </p>
          )}
          {!review && !broke && !lesson && chips.length > 0 && <div className="flex-none max-sm:hidden">{adjust}</div>}
          </div>
          <div className={outside ? 'felt' : 'felt inner'} onPointerLeave={e => e.pointerType === 'mouse' && setFocus(lesson ? '' : chips.length ? chips[chips.length - 1].id : focus)}>{shown.map(cell)}</div>
          <div className="controls items-center max-sm:grid sm:mt-0.5 sm:flex sm:flex-wrap sm:gap-2.5">
            <div className="values mr-1.5 flex gap-2" role="group" aria-label="Chip value">
              {tokens.map(v => <button key={v} className={'chip v' + v} aria-pressed={v === value} aria-label={`$${v} chip`} onPointerDown={e => { setValue(v); grab(e, v) }} onClick={() => setValue(v)}>{v}</button>)}
            </div>
            <div className="sm:hidden">{adjust}</div>
            <div className="launch">
              <button className="go spin" data-key="space" disabled={!spinning && (!chips.length || !matches || (review && !batch) || !!ready?.done)} onClick={() => { if (!spinning) void spin(); else if (land.current) { setSkipped(true); land.current() } }}>{spinning ? 'Skip' : 'Spin'}</button>
              <select aria-label="How many spins" title="How many spins" value={times} disabled={spinning} onChange={e => setTimes(Number(e.target.value))}>{TIMES.map(n => <option key={n} value={n}>×{n}</option>)}</select>
            </div>
            {(undo.length > 0 || !!lesson || !last.length || chips.length > 0) && <button data-key="u" disabled={spinning || !undo.length} onClick={() => { setChips(undo[undo.length - 1]); setUndo(undo.slice(0, -1)) }}>Undo</button>}
            {!lesson && last.length > 0 && !chips.length
              ? <button data-key="r" className={undo.length ? '' : 'again'} disabled={spinning || lastTotal > balance} onClick={() => edit(last)}>{undo.length ? 'Repeat' : 'Repeat bet'}</button>
              : <button data-key="c" disabled={spinning || !chips.length} onClick={() => { edit([]); setFirst('') }}>Clear</button>}
          </div>
          {!review && !broke && <div className="summary">
            {prefs.chance && priced.length > 0
              ? <p className="chance" aria-live="polite"><i style={{ '--p': (wins / pockets) * 100 + '%' } as CSSProperties} /><span><b>{((wins / pockets) * 100).toFixed(1)}%</b> chance to profit</span><Gist bets={priced} pockets={order(american)} /></p>
              : <p className="text-soft">{prefs.chance && !lesson && 'Place a chip to see your chances.'}</p>}
            <div className="flex flex-wrap items-center gap-2.5">
              {prefs.chance && <button aria-expanded={open === 'results'} disabled={!priced.length} onClick={() => show('results')}>All results</button>}
              {lesson ? <>
                {!matches && <button disabled={spinning || !orders.length} onClick={() => edit(orders)}>{chips.length ? 'Fix my bet' : 'Place it for me'}</button>}
                <label className="auto"><input type="checkbox" checked={auto} onChange={e => setPref('auto', e.target.checked)} />Place every bet for me</label>
              </> : <button aria-expanded={open === 'tools'} onClick={() => show('tools')}>Bet tools{spread !== 0 && <i className="dot" title="Neighbours or between is on" />}</button>}
            </div>
          </div>}
          {!review && !broke && open === 'results' && prefs.chance && priced.length > 0 && <Outcomes pockets={order(american)} bets={priced} paid={tally.cost} />}
          {!review && !broke && open === 'tools' && !lesson && <section className="panel tools" aria-label="Bet tools">
            <div role="group" aria-label="Ready-made bets"><h3>Ready-made</h3><div>
              {tries(cash).map(([name, bet]) => <button key={name} disabled={spinning} onClick={() => {
                if (totalOf(bet) > wallet.balance) return
                edit(bet); setFocus(bet[0].id)
              }}>{name}</button>)}
            </div></div>
            <div role="group" aria-label="Your bets"><h3>Your bets</h3><div>
              {mine.map((b, i) => b.every(c => byId.has(c.id)) && <span key={i} className="kept">
                <button disabled={spinning || totalOf(b) > wallet.balance} title={b.map(c => `${money(c.amount)} on ${nameOf(c.id)}`).join(', ')} onClick={() => { edit(b); setFocus(b[0].id) }}>{titleOf(b)}, {money(totalOf(b))}</button>
                <button aria-label={`Remove saved bet ${titleOf(b)}`} title="Remove saved bet" onClick={() => keepBets(mine.filter((_, j) => j !== i))}>×</button>
              </span>)}
              <button disabled={!chips.length || mine.length >= MOST_SAVED || mine.some(b => same(sums(b), placed))} title={mine.length >= MOST_SAVED ? `You can save ${MOST_SAVED} bets. Remove one first.` : 'Keep these bets for next time'} onClick={() => keepBets([...mine, [...placed].map(([id, amount]) => ({ id, amount }))])}>Save this bet</button>
            </div></div>
            <div role="group" aria-label="Change every bet"><h3>All bets</h3><div>
              <button disabled={spinning || !chips.length || same(sums(shrunk), placed)} aria-label={`Divide every bet by ${factor}`} onClick={() => edit(shrunk)}>÷{factor}</button>
              <button disabled={spinning || !chips.length || totalOf(grown) > wallet.balance} aria-label={`Multiply every bet by ${factor}`} onClick={() => edit(grown)}>×{factor}</button>
              <select aria-label="Multiply or divide by" value={factor} onChange={e => setFactor(Number(e.target.value))}>{FACTORS.map(n => <option key={n} value={n}>by {n}</option>)}</select>
              <button disabled={spinning || !chips.length || same(sums(flipped), placed)} title="Red to black, odd to even, low to high, and dozens or columns to the ones you left open. Numbers stay." onClick={() => edit(flipped)}>Flip to opposite</button>
            </div></div>
            <div role="group" aria-label="One tap on a number bets on"><h3>A tap bets on</h3><div>
              <select className="spread" aria-label="One tap on a number bets on" value={spread} disabled={spinning} onChange={e => { const v = e.target.value; setSpread((v === 'wheel' || v === 'count' ? v : Number(v)) as Spread); setFirst('') }}>
                <option value={0}>That number only</option>
                <optgroup label="Neighbours on the wheel">{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>It and {n} each side on the wheel</option>)}</optgroup>
                <optgroup label="Between two numbers"><option value="wheel">Everything between two, on the wheel</option><option value="count">Everything between two, 1, 2, 3…</option></optgroup>
              </select>
            </div></div>
            <div role="group" aria-label="After a spin"><h3>After a spin</h3><div>
              <label className="auto"><input type="checkbox" checked={prefs.keep} onChange={e => setPref('keep', e.target.checked)} />Keep my bets on the table</label>
            </div></div>
          </section>}
          {drag && <div ref={ghost} className={`flying ${drag.from ? '' : 'chip v' + drag.amount} ${drag.from && !drag.over ? 'leaving' : ''}`} aria-hidden="true">{drag.amount}</div>}
        </div>
      </div>
    </>
  )
}
