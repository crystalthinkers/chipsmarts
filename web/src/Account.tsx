import { useState, type FormEvent } from 'react'
import { api, message, type User } from './api'
import { go } from './router'

export function Account({ onDone, next }: { onDone: (u: User) => void; next: string | null }) {
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      const body = { username: f.get('username'), password: f.get('password'), adult: f.get('adult') === 'on' }
      onDone(await api<User>(joining ? '/signup' : '/login', 'POST', body))
      // Only follow links within this site.
      go(next && /^\/(?![/\\])/.test(next) ? next : '/mine')
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }

  return (
    <section className="band white"><div className="max-w-lg">
      <h1>{joining ? 'Create your profile' : 'Sign in'}</h1>
      <p className="mt-3 text-lg text-soft">A profile keeps your strategies and lets you publish them. You can build and test without one.</p>
      <form className="mt-6 mb-2.5" onSubmit={submit}>
        <label>Username<input name="username" autoComplete="username" required minLength={3} maxLength={24} pattern="[A-Za-z0-9_\-]+" title="Letters, digits, hyphens and underscores" /></label>
        <label>Password<input name="password" type="password" autoComplete={joining ? 'new-password' : 'current-password'} required minLength={joining ? 10 : 1} maxLength={200} /></label>
        {joining && <p className="text-[15px] text-soft">At least 10 characters. There is no email reset, so keep it in a password manager.</p>}
        {joining && <label className="check"><input type="checkbox" name="adult" required />I am of legal gambling age where I live</label>}
        {error && <p className="rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
        <button className="go" disabled={busy}>{joining ? 'Create profile' : 'Sign in'}</button>
      </form>
      <button className="text" onClick={() => { setJoining(!joining); setError('') }}>{joining ? 'I already have a profile' : 'Create a new profile'}</button>
    </div></section>
  )
}
