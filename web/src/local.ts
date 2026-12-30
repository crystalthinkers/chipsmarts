// Stands in for the server in the browser-only build. Strategies are kept in this browser.
import type { Draft, Saved, Stats } from './api'
import { ask, seed } from './engine'

const KEY = 'chipsmarts-strategies'

function read(): Saved[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
function write(list: Saved[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    throw new Error("This browser isn't letting the site save. Check that storage is allowed and you're not in a private window.")
  }
}

export async function local(path: string, method: string, body: unknown, signal?: AbortSignal): Promise<unknown> {
  const id = Number(/^\/strategies\/(\d+)$/.exec(path)?.[1])
  const find = () => {
    const s = read().find(s => s.id === id)
    if (!s) throw new Error("That strategy isn't saved in this browser. Ask whoever sent it for a share link.")
    return s
  }
  if (path === '/me') return { username: 'you' }
  if (path === '/builtins') return ask({ job: 'builtins' })
  if (path === '/simulate') {
    const { strategy, settings } = body as Draft
    const result = await ask({ job: 'simulate', strategy, settings, seed: seed() })
    signal?.throwIfAborted()
    return result
  }
  if (path === '/run') return ask({ job: 'run', ...(body as Pick<Draft, 'strategy' | 'settings'> & { pockets: number[]; from: number }) })
  if (path === '/game') {
    const reply = await ask({ job: 'game', request: body })
    signal?.throwIfAborted()
    return reply
  }
  if (path === '/sizes') {
    const sizes = await ask({ job: 'sizes', ...(body as Pick<Draft, 'strategy' | 'settings'> & { openings: number[] }), seed: seed() })
    signal?.throwIfAborted()
    return sizes
  }
  if (path === '/coach') {
    const advice = await ask({ job: 'coach', ...(body as Pick<Draft, 'strategy' | 'settings'> & { pockets: number[] }) })
    signal?.throwIfAborted()
    return advice
  }
  if (path === '/strategies' && method === 'GET') return read()
  if (method === 'GET') return find()
  if (method === 'DELETE') return write(read().filter(s => s.id !== id))

  const d = body as Draft
  const name = d.name.trim()
  if (!name) throw new Error('Give the strategy a name of up to 60 characters.')
  await ask({ job: 'check', strategy: d.strategy, settings: d.settings })
  const stats = await ask<Stats>({ job: 'stats', strategy: d.strategy, seed: seed() })
  const old = method === 'PUT' ? find() : undefined
  const list = read()
  const saved: Saved = {
    id: old?.id ?? Math.max(Date.now(), ...list.map(s => s.id + 1)),
    author: 'you', name, notes: d.notes.trim(), strategy: d.strategy, settings: d.settings, stats, published: false, updated: Math.floor(Date.now() / 1000),
  }
  write([saved, ...list.filter(s => s.id !== saved.id)])
  return saved
}
