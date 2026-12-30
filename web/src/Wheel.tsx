const EUROPEAN = '0 32 15 19 4 21 2 25 17 34 6 27 13 36 11 30 8 23 10 5 24 16 33 1 20 14 31 9 22 18 29 7 28 12 35 3 26'.split(' ')
const AMERICAN = '0 28 9 26 30 11 7 20 32 17 5 22 34 15 3 24 36 13 1 00 27 10 25 29 12 8 19 31 18 6 21 33 16 4 23 35 14 2'.split(' ')
export const order = (american: boolean) => (american ? AMERICAN : EUROPEAN)

const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36])
export const isRed = (n: string) => REDS.has(Number(n))
export const colour = (n: string) => (Number(n) === 0 ? '#0f8a5a' : isRed(n) ? '#d81e3a' : '#15172b')

const pt = (r: number, deg: number) => {
  const q = ((deg - 90) * Math.PI) / 180
  return `${(300 + r * Math.cos(q)).toFixed(1)} ${(300 + r * Math.sin(q)).toFixed(1)}`
}
const pocket = (r1: number, r2: number, i: number, A: number) => {
  const a = (i - 0.5) * A, b = (i + 0.5) * A
  return `M${pt(r2, a)}A${r2} ${r2} 0 0 1 ${pt(r2, b)}L${pt(r1, b)}A${r1} ${r1} 0 0 0 ${pt(r1, a)}Z`
}

export function Wheel({ american, turn, rolling, quick, result }: { american: boolean; turn: number; rolling: boolean; quick?: boolean; result?: string }) {
  const numbers = order(american), A = 360 / numbers.length
  return (
    <svg className={quick ? 'wheel quick' : 'wheel'} viewBox="0 0 612 612" role="img" aria-label={american ? 'American wheel with 0 and 00' : 'European wheel with a single 0'}>
      <defs>
        <linearGradient id="wood" x2="1" y2="1"><stop stopColor="#b5622f" /><stop offset="1" stopColor="#521f12" /></linearGradient>
        <radialGradient id="pearl" cx=".35" cy=".3"><stop stopColor="#fff" /><stop offset="1" stopColor="#c9cfe8" /></radialGradient>
        <linearGradient id="brass" x2="1" y2="1"><stop stopColor="#ffeab0" /><stop offset="1" stopColor="#b17a22" /></linearGradient>
      </defs>
      <ellipse cx="314" cy="322" rx="286" ry="282" fill="#0d1766" />
      <circle cx="300" cy="300" r="288" fill="url(#wood)" />
      <circle cx="300" cy="300" r="244" fill="url(#brass)" />
      <g key={numbers.length} className="disc" style={{ transform: `rotate(${turn}deg)` }}>
        {numbers.map((n, i) => (
          <g key={n}>
            <path d={pocket(180, 238, i, A)} fill={colour(n)} stroke="#ffe2a0" strokeWidth="1.5" />
            <path d={pocket(134, 180, i, A)} fill={colour(n)} stroke="#ffe2a0" strokeWidth="1.5" />
            <path d={pocket(134, 180, i, A)} opacity=".28" />
            <text x="300" y="99" transform={`rotate(${i * A} 300 300)`} textAnchor="middle" fill="#fff" fontWeight="700" fontSize="25">{n}</text>
          </g>
        ))}
        <circle cx="300" cy="300" r="134" fill="url(#wood)" stroke="#ffe2a0" strokeWidth="3" />
        {[0, 90, 180, 270].map(a => (
          <g key={a} transform={`rotate(${a} 300 300)`}><path d="M293 300L296 222H304L307 300Z" fill="url(#brass)" /><circle cx="300" cy="216" r="12" fill="url(#brass)" /></g>
        ))}
        <circle cx="300" cy="300" r="40" fill="url(#brass)" />
        <circle cx="300" cy="300" r="19" fill="#8a5a1a" />
      </g>
      {result && <g className="landed"><circle cx="300" cy="300" r="104" fill={colour(result)} stroke="#fff" strokeWidth="8" /><text x="300" y="340" textAnchor="middle" fill="#fff" fontWeight="800" fontSize="112">{result}</text></g>}
      <g key={turn} className={rolling ? 'ball rolling' : 'ball'}><g><circle cx="304" cy="144" r="13" fill="#0006" /><circle cx="300" cy="138" r="13" fill="url(#pearl)" /></g></g>
    </svg>
  )
}
