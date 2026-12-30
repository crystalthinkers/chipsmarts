import type { Settings, Strategy } from './api'

type Request =
  | { job: 'builtins' }
  | { job: 'check'; strategy: Strategy; settings: Settings }
  | { job: 'simulate'; strategy: Strategy; settings: Settings; seed: number }
  | { job: 'game'; request: unknown }
  | { job: 'run'; strategy: Strategy; settings: Settings; pockets: number[]; from: number }
  | { job: 'sizes'; strategy: Strategy; settings: Settings; openings: number[]; seed: number }
  | { job: 'coach'; strategy: Strategy; settings: Settings; pockets: number[] }
  | { job: 'stats'; strategy: Strategy; seed: number }

const waiting = new Map<number, { done: (v: unknown) => void; fail: (e: Error) => void }>()
let count = 0
let worker: Worker | undefined

function start() {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data }) => {
    const job = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.error) job?.fail(new Error(data.error))
    else job?.done(data.ok)
  }
  w.onerror = () => {
    waiting.forEach(j => j.fail(new Error("The simulator couldn't start. Reload the page to try again.")))
    waiting.clear()
  }
  return w
}

export const seed = () => crypto.getRandomValues(new Uint32Array(1))[0]

export function ask<T>(request: Request): Promise<T> {
  worker ??= start()
  return new Promise<unknown>((done, fail) => {
    waiting.set(++count, { done, fail })
    worker!.postMessage({ id: count, url: new URL('engine.wasm', document.baseURI).href, request })
  }) as Promise<T>
}
