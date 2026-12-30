import { canon, inside } from './table'

export type Step = { op: 'same' } | { op: 'reset' } | { op: 'percent'; by: number } | { op: 'units'; by: number }
export type Progression =
  | { type: 'rules'; onLoss: Step; onWin: Step; resetAfterWins: number; resetAfterLosses: number }
  | { type: 'fibonacci' }
  | { type: 'labouchere'; line: number[] }
  | { type: 'sequence'; steps: number[] }
  | { type: 'grind' }
export type Strategy = {
  legs: { cover: string; share: number }[]
  progression: Progression
  stake: { type: 'fixed' } | { type: 'percent'; pct: number }
  stopWinPct: number
  stopLossPct: number
}
export type Settings = { wheel: 'european' | 'french' | 'american'; bankroll: number; openingBet: number; tableLimit: number; spins: number }
export type Stats = Record<
  'winChance' | 'houseEdge' | 'ahead' | 'behind' | 'broke' | 'averageWagered' | 'averageCost' | 'lowFinish' | 'medianFinish' | 'highFinish' | 'topBet',
  number
>
export type Builtin = { key: string; name: string; group: string; how: string; example: string; verdict: string; strategy: Strategy }
export type SampleSpin = { pocket: string; stake: number; net: number; bankroll: number }
export type Compared = { key: string; name: string; stats: Stats }
export type Report = { stats: Stats; paths: [number, number][][]; sample: SampleSpin[]; compare: Compared[]; wheels: Compared[] }
export type Draft = { name: string; notes: string; strategy: Strategy; settings: Settings }
export type Saved = Draft & { id: number; author: string; stats: Stats; published: boolean; updated: number }
export type Advice = { spin: number; bets: { cover: string; amount: number }[]; why: string; bankroll: number; done: string | null }
export type BetSize = { openingBet: number; stats: Stats }
export type User = { username: string }

export const STANDARD: Settings = { wheel: 'european', bankroll: 1000, openingBet: 10, tableLimit: 500, spins: 200 }

/** True in the browser-only build, which has no server behind it. */
export const STATIC = import.meta.env.MODE === 'pages'

export async function api<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  if (STATIC) return (await import('./local')).local(path, method, body, signal) as Promise<T>
  let r: Response
  try {
    r = await fetch('/api' + path, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new Error("Can't reach the server. Check that it's running and try again.")
  }
  if (r.status === 204) return undefined as T
  const data = await r.json().catch(() => null)
  if (!r.ok) throw new Error(data?.error ?? 'Some of those values are not valid.')
  return data as T
}

let builtins: Promise<Builtin[]> | undefined
export const getBuiltins = () =>
  (builtins ??= api<Builtin[]>('/builtins').catch(e => {
    builtins = undefined
    throw e
  }))

export const usd = (n: number) => (n < -0.5 ? '−' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US')
export const pct = (x: number, digits = 0) =>
  x > 0 && x < 0.01 && !digits ? '<1%' : x < 1 && x > 0.99 && !digits ? '>99%' : (x * 100).toFixed(digits) + '%'
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

const GROUPS: Record<number, string> = { 6: 'Six numbers', 4: 'Four numbers', 3: 'Three numbers', 2: 'Two numbers' }
const table = (american: boolean): [string, string, string][] => [
  ...([['red', 'Red'], ['black', 'Black'], ['odd', 'Odd'], ['even', 'Even'], ['low', '1 to 18'], ['high', '19 to 36']] as const).map(([k, n]): [string, string, string] => [k, n, 'Half the numbers']),
  ...['First', 'Second', 'Third'].map((w, i): [string, string, string] => ['dozen' + (i + 1), w + ' dozen', 'Twelve numbers']),
  ...['First', 'Second', 'Third'].map((w, i): [string, string, string] => ['col' + (i + 1), w + ' column', 'Twelve numbers']),
  ...inside(american).map((b): [string, string, string] => [b.id, b.name, GROUPS[b.numbers.length]]).sort((a, b) => b[0].split('-').length - a[0].split('-').length),
  ...(american ? [['first5', 'First five (0, 00, 1, 2, 3)', 'Zero bets'], ['n00', 'Number 00', 'One number']] as [string, string, string][] : []),
  ...Array.from({ length: 37 }, (_, i): [string, string, string] => ['n' + i, 'Number ' + i, 'One number']),
]
/** Every bet as [cover, name, group], for each kind of table. */
export const COVERS = { american: table(true), european: table(false) }
const names = new Map([...COVERS.american, ...COVERS.european].map(([k, n]) => [k, n]))
const coverName = { get: (cover: string) => names.get(canon(cover)) }

const step = (s: Step) =>
  s.op === 'same' ? 'keep the same bet'
  : s.op === 'reset' ? 'return to the opening bet'
  : s.op === 'percent' ? `${s.by < 0 ? 'cut' : 'raise'} the bet by ${Math.abs(s.by)}%`
  : `${s.by < 0 ? 'lower' : 'raise'} the bet by ${Math.abs(s.by)} opening ${Math.abs(s.by) === 1 ? 'bet' : 'bets'}`

export const coverText = (s: Strategy) => {
  const t = s.legs.map(l => (s.legs.length > 1 ? Math.round(l.share * 10) / 10 + '% on ' : '') + (coverName.get(l.cover) ?? l.cover)).join(', ')
  return t + (s.stake.type === 'percent' ? `, ${s.stake.pct}% of bankroll` : '')
}
export const moveText = ({ progression: p }: Strategy) =>
  p.type === 'rules' && p.onLoss.op === 'same' && p.onWin.op === 'same' ? 'Keep the same bet, win or lose' : p.type === 'fibonacci' ? 'Fibonacci steps' : p.type === 'labouchere' ? `Labouchère line ${p.line.join(', ')}` : p.type === 'sequence' ? `Steps ${p.steps.join(', ')} after each win, back to the start after a loss` : p.type === 'grind' ? "Oscar's Grind steps" : `Lose: ${step(p.onLoss)}. Win: ${step(p.onWin)}`

/** A strategy in one or two plain sentences. */
export const describe = (s: Strategy) => `${coverText(s)}. ${moveText(s)}.`
