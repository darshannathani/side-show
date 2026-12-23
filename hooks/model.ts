import type { Item, Version } from '../types'

export type Row = {
  text: string
  by: number
  isRemoved: boolean
  /** The whole row is written ~~struck through~~. */
  isStruck?: boolean
}

const MAX_VERSIONS = 50
const MAX_CELL = 48

/** Lines that differ only in spacing or table padding count as unchanged. */
const normal = (line: string) =>
  line.replace(/[-─]{3,}/g, '---').replace(/\s+/g, ' ').trim()

type Op = { kind: 'same' | 'added' | 'removed'; before: number; after: number }

/** A line diff by longest common subsequence. */
export function diff(before: string[], after: string[]): Op[] {
  const a = before.map(normal)
  const b = after.map(normal)
  const ops: Op[] = []
  let i = 0
  let j = 0

  if (a.length * b.length <= 1_000_000) {
    const w = b.length + 1
    const len = new Uint32Array((a.length + 1) * w)
    for (let x = a.length - 1; x >= 0; x--) {
      for (let y = b.length - 1; y >= 0; y--) {
        len[x * w + y] =
          a[x] === b[y]
            ? len[(x + 1) * w + y + 1]! + 1
            : Math.max(len[(x + 1) * w + y]!, len[x * w + y + 1]!)
      }
    }
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        ops.push({ kind: 'same', before: i++, after: j++ })
      } else if (len[(i + 1) * w + j]! >= len[i * w + j + 1]!) {
        ops.push({ kind: 'removed', before: i++, after: j })
      } else {
        ops.push({ kind: 'added', before: i, after: j++ })
      }
    }
  }
  while (i < a.length) ops.push({ kind: 'removed', before: i++, after: j })
  while (j < b.length) ops.push({ kind: 'added', before: i, after: j++ })

  return ops
}

export const latest = (item: Item): Version =>
  item.versions[item.versions.length - 1]!

/** The item with `content` as its newest version; itself when nothing changed. */
export function addVersion(
  item: Item,
  made: Omit<Version, 'n' | 'blame'>,
): Item {
  const lines = made.content.split('\n')
  const last = item.versions[item.versions.length - 1]
  if (last === undefined) {
    return {
      ...item,
      versions: [{ ...made, n: 1, blame: lines.map(() => 1) }],
    }
  }
  const n = last.n + 1
  const blame = lines.map(() => n)
  const ops = diff(last.content.split('\n'), lines)
  if (ops.every(op => op.kind === 'same')) return item
  for (const op of ops) {
    if (op.kind === 'same') blame[op.after] = last.blame[op.before] ?? last.n
  }

  return {
    ...item,
    versions: [...item.versions, { ...made, n, blame }].slice(-MAX_VERSIONS),
  }
}

export function changesIn(version: Version, before: Version | undefined) {
  if (before === undefined) return { added: 0, removed: 0 }
  const ops = diff(before.content.split('\n'), version.content.split('\n'))

  return {
    added: ops.filter(op => op.kind === 'added').length,
    removed: ops.filter(op => op.kind === 'removed').length,
  }
}

/** What a version draws: its lines, with the removed ones when `before` is given. */
export function rowsOf(version: Version, before?: Version): Row[] {
  const lines = version.content.split('\n')
  const own = (at: number): Row => ({
    text: lines[at] ?? '',
    by: version.blame[at] ?? version.n,
    isRemoved: false,
  })
  if (before === undefined) return layOut(lines.map((_, at) => own(at)))
  const old = before.content.split('\n')

  return layOut(
    diff(old, lines).map(op =>
      op.kind === 'removed'
        ? { text: old[op.before] ?? '', by: version.n, isRemoved: true }
        : own(op.after),
    ),
  )
}

const plain = (text: string) =>
  text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[ \]/g, '☐')
    .replace(/\[[xX]\]/g, '☑')

const STRUCK_LINE = /^(\s*(?:[-*+]|\d+\.)?\s*(?:\[[ xX]\])?\s*)~~(.+)~~\s*$/
const STRUCK_CELL = /^~~(.+)~~$/

const isTable = (line: string) => /^\s*\|.*\|\s*$/.test(line)
const isRule = (cells: string[]) => cells.every(c => /^:?-+:?$/.test(c))

const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map(cell => {
      const text = plain(cell.trim().replace(/\\\|/g, '|'))

      const inner = STRUCK_CELL.exec(text)?.[1]
      const cut = (all: string) =>
        all.length > MAX_CELL ? `${all.slice(0, MAX_CELL - 1)}…` : all

      return inner === undefined ? cut(text) : `~~${cut(inner)}~~`
    })

/** Pads each run of table lines so its columns line up. */
function layOut(rows: Row[]): Row[] {
  const out: Row[] = []
  let at = 0
  while (at < rows.length) {
    if (!isTable(rows[at]!.text)) {
      const row = rows[at]!
      out.push({
        ...row,
        text: plain(row.text.replace(STRUCK_LINE, '$1$2')),
        isStruck: STRUCK_LINE.test(row.text),
      })
      at++
      continue
    }
    let end = at
    while (end < rows.length && isTable(rows[end]!.text)) end++
    const written = rows.slice(at, end).map(row => cellsOf(row.text))
    const struck = written.map(cells =>
      cells.every(cell => cell === '' || STRUCK_CELL.test(cell)),
    )
    const run = written.map((cells, y) =>
      struck[y] ? cells.map(cell => cell.replace(STRUCK_CELL, '$1')) : cells,
    )
    const widths: number[] = []
    for (const cells of run) {
      if (isRule(cells)) continue
      cells.forEach((c, x) => (widths[x] = Math.max(widths[x] ?? 1, c.length)))
    }
    run.forEach((cells, y) => {
      const text = isRule(cells)
        ? widths.map(w => '─'.repeat(w)).join('─┼─')
        : widths.map((w, x) => (cells[x] ?? '').padEnd(w)).join(' │ ')
      out.push({ ...rows[at + y]!, text, isStruck: struck[y] ?? false })
    })
    at = end
  }

  return out
}

const VERB = '(?:show|open|display|view|see|bring up|pull up)'
const NAME =
  '(?:ss|side[ -]?show|remember(?:ed)?(?: (?:items|list|things|stuff))?)'
const PLACE = '(?: (?:side )?(?:panel|pane|sidebar|window))?'
const ASK = new RegExp(
  `^(?:please |can you |could you )?(?:${VERB}(?: me)?(?: the| my)? ${NAME}${PLACE}|/?${NAME}${PLACE} ${VERB})(?: please)?$`,
)

/**
 * The person's own words: the app can put hidden `<system-reminder>` blocks
 * before or after them. A block cut off before its end hides all that follows.
 */
export function ownWords(text: string): string {
  const open = '<system-reminder>'
  const close = '</system-reminder>'
  let words = text.trim()
  while (words.startsWith(open)) {
    const end = words.indexOf(close)
    if (end === -1) return ''
    words = words.slice(end + close.length).trim()
  }
  while (words.endsWith(close)) {
    const start = words.lastIndexOf(open)
    if (start === -1) break
    words = words.slice(0, start).trim()
  }

  return words
}

/** Whether a whole prompt only asks to see the panel ("show side show"). */
export const asksForPanel = (text: string) =>
  ASK.test(text.toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim())

export function newId(title: string, items: readonly Item[]): string {
  const base =
    title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
    'item'
  let id = base
  for (let n = 2; items.some(item => item.id === id); n++) id = `${base}-${n}`

  return id
}

export function stamp(ms: number): string {
  const d = new Date(ms)
  const two = (n: number) => String(n).padStart(2, '0')

  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} - ${two(d.getHours())}:${two(d.getMinutes())}`
}
