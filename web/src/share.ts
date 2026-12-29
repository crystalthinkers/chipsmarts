import type { Draft } from './api'

/** A strategy packed into a link, so it can be shared without a server. */
export function shareUrl({ name, notes, strategy, settings }: Draft) {
  const bytes = new TextEncoder().encode(JSON.stringify({ name, notes, strategy, settings }))
  const code = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return location.href.split('#')[0] + '#/lab?share=' + code
}

/** Reads a shared link. Links can come from anyone, so everything in them is checked. */
export async function readShare(code: string): Promise<Draft> {
  try {
    const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
    const d = JSON.parse(new TextDecoder().decode(bytes)) as Draft
    const { ask } = await import('./engine')
    await ask({ job: 'check', strategy: d.strategy, settings: d.settings })
    return { name: String(d.name).slice(0, 60), notes: String(d.notes ?? '').slice(0, 600), strategy: d.strategy, settings: d.settings }
  } catch {
    throw new Error('This share link is damaged or incomplete. Ask for a new one.')
  }
}
