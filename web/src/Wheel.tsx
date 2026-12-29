import { useRef, useState } from 'react'

const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36])
export const colour = (n: string | number) => (Number(n) === 0 ? '#14915f' : REDS.has(Number(n)) ? '#c4162f' : '#161616')
const A = 360 / 37

const pt = (r: number, deg: number) => {
  const q = ((deg - 90) * Math.PI) / 180
  return `${(300 + r * Math.cos(q)).toFixed(1)} ${(300 + r * Math.sin(q)).toFixed(1)}`
}
const pocket = (r1: number, r2: number, i: number) => {
  const a = (i - 0.5) * A, b = (i + 0.5) * A
  return `M${pt(r2, a)}A${r2} ${r2} 0 0 1 ${pt(r2, b)}L${pt(r1, b)}A${r1} ${r1} 0 0 0 ${pt(r1, a)}Z`
}

/** The wheel, plus a spin button and recent results. */
export function useWheel() {
  const [turn, setTurn] = useState(0)
  const [history, setHistory] = useState<number[]>([])
  const busy = useRef(false)

  const spin = () => {
    if (busy.current) return
    busy.current = true
    const i = Math.floor(Math.random() * 37)
    setTurn(t => Math.ceil(t / 360) * 360 + 1440 - i * A)
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    setTimeout(() => {
      busy.current = false
      setHistory(h => [ORDER[i], ...h].slice(0, 8))
    }, still ? 0 : 3650)
  }

  const wheel = (
    <svg className="wheel" viewBox="0 0 600 600" role="img" aria-label="European roulette wheel with 37 pockets">
      <defs>
        <linearGradient id="wood" x2="1" y2="1"><stop stopColor="#a4562b" /><stop offset="1" stopColor="#4b1f10" /></linearGradient>
        <linearGradient id="brass" x2="1" y2="1"><stop stopColor="#ffe9b0" /><stop offset="1" stopColor="#a87625" /></linearGradient>
      </defs>
      <ellipse cx="312" cy="318" rx="282" ry="278" fill="#063a2b" />
      <circle cx="300" cy="300" r="284" fill="url(#wood)" />
      <circle cx="300" cy="300" r="240" fill="url(#brass)" />
      <g className="disc" style={{ transform: `rotate(${turn}deg)` }}>
        {ORDER.map((n, i) => (
          <g key={n}>
            <path d={pocket(182, 234, i)} fill={colour(n)} stroke="#f3d083" strokeWidth="1.5" />
            <path d={pocket(136, 182, i)} fill={colour(n)} stroke="#f3d083" strokeWidth="1.5" />
            <path d={pocket(136, 182, i)} opacity=".28" />
            <text x="300" y="100" transform={`rotate(${i * A} 300 300)`} textAnchor="middle" fill="#fff" fontWeight="600" fontSize="23">{n}</text>
          </g>
        ))}
        <circle cx="300" cy="300" r="136" fill="url(#wood)" stroke="#f3d083" strokeWidth="3" />
        {[0, 90, 180, 270].map(a => (
          <g key={a} transform={`rotate(${a} 300 300)`}><path d="M294 300L296 222H304L306 300Z" fill="url(#brass)" /><circle cx="300" cy="216" r="11" fill="url(#brass)" /></g>
        ))}
        <circle cx="300" cy="300" r="38" fill="url(#brass)" />
        <circle cx="300" cy="300" r="18" fill="#8a5a1a" />
      </g>
      <circle cx="303" cy="144" r="10" fill="#0006" />
      <circle cx="300" cy="140" r="10" fill="#fff" />
    </svg>
  )
  const results = (
    <div className="last" aria-live="polite">
      {history.length ? history.map((n, i) => <i key={history.length - i} style={{ background: colour(n) }}>{n}</i>) : 'Your spins will line up here. The wheel remembers none of them.'}
    </div>
  )
  return { wheel, results, spin }
}
