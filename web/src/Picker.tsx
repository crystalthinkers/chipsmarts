import { useEffect, useRef } from 'react'
import type { Builtin } from './api'

/** The famous systems as a row of pills. */
export function Picker({ list, value, pick, extra }: { list: Builtin[]; value?: string; pick: (b: Builtin) => void; extra?: string }) {
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Keep the chosen pill in view inside the row, without moving the page.
    const el = row.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (el && row.current) row.current.scrollTo({ left: el.offsetLeft - 24, behavior: 'smooth' })
  }, [value])
  return (
    <div className="picker" role="group" aria-label="Betting system" ref={row}>
      {extra && <button type="button" aria-pressed="true">{extra}</button>}
      {list.map(b => <button type="button" key={b.key} aria-pressed={!extra && b.key === value} onClick={() => pick(b)}>{b.name}</button>)}
    </div>
  )
}
