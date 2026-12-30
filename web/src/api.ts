export type Step = { op: 'same' } | { op: 'reset' } | { op: 'percent'; by: number } | { op: 'units'; by: number }
export type Progression =
  | { type: 'rules'; onLoss: Step; onWin: Step; resetAfterWins: number; resetAfterLosses: number }
  | { type: 'fibonacci' }
  | { type: 'labouchere'; line: number[] }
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
export type Builtin = { key: string; name: string; how: string; verdict: string; strategy: Strategy }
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

const SIX = ['1 to 6', '7 to 12', '13 to 18', '19 to 24', '25 to 30', '31 to 36']
export const COVERS: [string, string][] = [
  ['red', 'Red'], ['black', 'Black'], ['odd', 'Odd'], ['even', 'Even'], ['low', '1 to 18'], ['high', '19 to 36'],
  ['dozen1', 'First dozen'], ['dozen2', 'Second dozen'], ['dozen3', 'Third dozen'],
  ['col1', 'First column'], ['col2', 'Second column'], ['col3', 'Third column'],
  ...SIX.map((s, i): [string, string] => ['six' + (i + 1), 'Six line ' + s]),
  ...Array.from({ length: 37 }, (_, i): [string, string] => ['n' + i, 'Number ' + i]),
  ['n00', 'Number 00'],
  ['first5', 'First five (0, 00, 1, 2, 3)'],
]
export const AMERICAN_ONLY = new Set(['n00', 'first5'])
const coverName = new Map(COVERS)

const step = (s: Step) =>
  s.op === 'same' ? 'keep the same bet'
  : s.op === 'reset' ? 'return to the opening bet'
  : s.op === 'percent' ? `${s.by < 0 ? 'cut' : 'raise'} the bet by ${Math.abs(s.by)}%`
  : `${s.by < 0 ? 'lower' : 'raise'} the bet by ${Math.abs(s.by)} opening ${Math.abs(s.by) === 1 ? 'bet' : 'bets'}`

export const coverText = (s: Strategy) => {
  const t = s.legs.map(l => (s.legs.length > 1 ? l.share + '% on ' : '') + (coverName.get(l.cover) ?? l.cover)).join(', ')
  return t + (s.stake.type === 'percent' ? `, ${s.stake.pct}% of bankroll` : '')
}
export const moveText = ({ progression: p }: Strategy) =>
  p.type === 'rules' && p.onLoss.op === 'same' && p.onWin.op === 'same' ? 'Keep the same bet, win or lose' : p.type === 'fibonacci' ? 'Fibonacci steps' : p.type === 'labouchere' ? `Labouchère line ${p.line.join(', ')}` : `Lose: ${step(p.onLoss)}. Win: ${step(p.onWin)}`

/** A strategy in one or two plain sentences. */
export const describe = (s: Strategy) => `${coverText(s)}. ${moveText(s)}.`
