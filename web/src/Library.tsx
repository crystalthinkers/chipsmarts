import { useEffect, useState } from 'react'
import { api, describe, message, STATIC, type Saved, type User } from './api'
import { Outcome } from './Results'
import { Link } from './router'

function List({ items, mine }: { items: Saved[]; mine?: boolean }) {
  return (
    <div className="saved">
      {items.map(s => (
        <article key={s.id}>
          <div>
            <h3><Link to={'/s/' + s.id}>{s.name}</Link></h3>
            <p className="text-soft">{STATIC ? 'Saved in this browser' : mine ? (s.published ? 'Published' : 'Private') : <>By <Link to={'/u/' + s.author}>{s.author}</Link></>}</p>
            <p>{describe(s.strategy)}</p>
            <div className="flex flex-wrap gap-2.5"><Link className="btn go" to={'/?play=s' + s.id}>Play with a coach</Link><Link className="btn" to={'/s/' + s.id}>Open</Link></div>
            {s.notes && <p className="text-soft">{s.notes}</p>}
          </div>
          <Outcome stats={s.stats} />
        </article>
      ))}
      {items.length > 0 && <p className="text-[15px] text-soft">Percentages use the same standard test for every strategy: European wheel, $1,000 bankroll, $10 opening bet, $500 limit, 200 spins. Strategies that bet on 00 are tested on an American wheel.</p>}
    </div>
  )
}

export function Mine({ user }: { user: User | null | undefined }) {
  const [items, setItems] = useState<Saved[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (user) api<Saved[]>('/strategies').then(setItems, e => setError(message(e)))
  }, [user])
  return (
    <section className="band white min-h-[60vh]">
      <h2>Saved strategies</h2>
      {user === null && <p className="mt-3 text-lg text-soft"><Link to="/account">Sign in</Link> to see the strategies you've saved.</p>}
      {error && <p className="rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
      {items && (items.length ? <List items={items} mine /> : <p className="mt-3 text-lg text-soft">Nothing saved yet. Build a strategy, name it and it will wait for you here.</p>)}
      {user && <div className="mt-5 flex flex-wrap gap-2.5"><Link className="btn go" to="/lab?from=build">Build a strategy</Link>{!STATIC && <Link className="btn" to={'/u/' + user.username}>View public profile</Link>}</div>}
    </section>
  )
}

export function Community({ author = '' }: { author?: string }) {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('new')
  const [page, setPage] = useState(0)
  const [data, setData] = useState<{ items: Saved[]; more: boolean }>()
  const [error, setError] = useState('')
  useEffect(() => {
    const stop = new AbortController()
    const timer = setTimeout(() => {
      api<{ items: Saved[]; more: boolean }>('/public?' + new URLSearchParams({ q, sort, author, page: String(page) }), 'GET', undefined, stop.signal).then(
        d => { setData(old => (page && old ? { items: [...old.items, ...d.items], more: d.more } : d)); setError('') },
        e => { if (!stop.signal.aborted) setError(message(e)) },
      )
    }, q ? 250 : 0)
    return () => { clearTimeout(timer); stop.abort() }
  }, [q, sort, author, page])

  return (
    <section className="band white min-h-[60vh]">
      <h1>{author || 'Community strategies'}</h1>
      <p className="mt-3 text-lg text-soft">{author ? `Strategies published by ${author}.` : 'Published by other players. Open one to test it at your own table, or save a copy and change it.'}</p>
      <div className="my-6 grid gap-3.5 sm:grid-cols-[minmax(0,1fr)_230px]">
        <label>Search<input type="search" value={q} onChange={e => { setQ(e.target.value); setPage(0) }} /></label>
        <label>Sort by<select value={sort} onChange={e => { setSort(e.target.value); setPage(0) }}>
          <option value="new">Newest</option><option value="cost">Lowest average cost</option><option value="broke">Least likely to go broke</option><option value="ahead">Most often ahead</option>
        </select></label>
      </div>
      {error && <p className="rounded-lg bg-red-100 px-3.5 py-2.5 font-semibold text-red-900" role="alert">{error}</p>}
      {data && (data.items.length ? <List items={data.items} /> : <p className="mt-3 text-lg text-soft">{q ? 'No published strategy matches that search.' : 'Nothing published yet.'}</p>)}
      {data?.more && <button onClick={() => setPage(page + 1)}>Show more</button>}
    </section>
  )
}
