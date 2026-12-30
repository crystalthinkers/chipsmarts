/** A bet inside the number grid. u runs away from zero and v away from the player, from 0 to 1 across the base number. */
export type Inside = { id: string; name: string; label: string; group: string; numbers: string[]; base: number; u: number; v: number; tight?: boolean }

const words = (n: string[]) => n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]

/** Every split, street, corner, six line and zero bet the table takes. */
export function inside(american: boolean): Inside[] {
  const list: Inside[] = []
  const add = (group: string, numbers: (string | number)[], base: number, u: number, v: number, tight?: boolean) => {
    const n = numbers.map(String), run = n.length > 2 && n.every((x, i) => !i || Number(x) === Number(n[i - 1]) + 1) && !n.includes('00')
    const label = run ? `${n[0]} to ${n[n.length - 1]}` : words(n)
    list.push({ id: 'n' + n.join('-'), name: `${group} ${label}`, label, group, numbers: n, base, u, v, tight })
  }
  for (let n = 1; n <= 36; n++) {
    const last = n > 33, edge = n % 3 === 0, first = n % 3 === 1
    if (!edge) add('Split', [n, n + 1], n, 0.5, 1)
    if (!last) add('Split', [n, n + 3], n, 1, 0.5)
    if (first) add('Street', [n, n + 1, n + 2], n, 0.5, 0)
    if (!last && !edge) add('Corner', [n, n + 1, n + 3, n + 4], n, 1, 1)
    if (!last && first) add('Six line', [n, n + 1, n + 2, n + 3, n + 4, n + 5], n, 1, 0)
  }
  add('Split', [0, 1], 1, 0, 0.5)
  if (american) {
    add('Split', ['00', 3], 3, 0, 0.5)
    add('Trio', ['00', 2, 3], 2, 0, 1)
    add('Split', ['00', 2], 2, 0, 0.75, true)
    add('Trio', [0, '00', 2], 2, 0, 0.5, true)
    add('Split', [0, 2], 2, 0, 0.25, true)
    add('Trio', [0, 1, 2], 1, 0, 1)
  } else {
    add('Split', [0, 2], 2, 0, 0.5)
    add('Split', [0, 3], 3, 0, 0.5)
    add('Trio', [0, 1, 2], 1, 0, 1)
    add('Trio', [0, 2, 3], 2, 0, 1)
    add('First four', [0, 1, 2, 3], 1, 0, 0)
  }
  return list
}

/** Older six-line names, such as six3, as the numbers they cover. */
export const canon = (cover: string) => {
  const m = /^six([1-6])$/.exec(cover)
  return m ? 'n' + Array.from({ length: 6 }, (_, i) => (Number(m[1]) - 1) * 6 + i + 1).join('-') : cover
}
