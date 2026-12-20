import { walkBlocks } from './blocks'
import type { Block } from './types'
export type ReplaceQuery = { query: string; caseSensitive?: boolean; words?: boolean; code?: boolean }
export function replaceText(blocks: Block[], opts: ReplaceQuery, replacement?: string, only?: number[]) {
  const hits: { block: string; before: string; match: string; after: string }[] = []
  if (!opts.query) return hits
  if (opts.query.length > 1024 || (replacement?.length || 0) > 8192) throw Error('Shorten the text first.')
  const needle = opts.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const word = '[\\p{L}\\p{M}\\p{N}_]'
  const re = new RegExp(
    opts.words ? '(?<!' + word + ')' + needle + '(?!' + word + ')' : needle,
    opts.caseSensitive ? 'gu' : 'giu',
  )
  const selected = only && new Set(only)
  let bytes = 0
  type Run = { type: string; text: string }
  function scan(runs: Run[], id: string) {
    if (!runs.length) return
    const s = runs.map((r) => r.text).join('')
    const edits: { from: number; to: number }[] = []
    for (const match of s.matchAll(re)) {
      const from = match.index!,
        to = from + match[0].length
      if (hits.length >= 5000) throw Error('Over 5,000 matches. Narrow the search.')
      if (replacement !== undefined && (!selected || selected.has(hits.length))) {
        bytes += replacement.length
        if (bytes > 2000000) throw Error('Reduce the number of changes.')
        edits.push({ from, to })
      }
      hits.push({
        block: id,
        match: match[0],
        before: s.slice(Math.max(0, from - 45), from),
        after: s.slice(to, to + 45),
      })
    }
    if (!edits.length) return
    let pos = 0,
      i = 0
    for (const run of runs) {
      const end = pos + run.text.length
      let result = '',
        cursor = pos
      while (i < edits.length && edits[i].from < end) {
        const { from, to } = edits[i]
        if (from >= pos) result += s.slice(cursor, from) + replacement
        cursor = Math.min(end, to)
        if (to > end) break
        i++
      }
      run.text = result + s.slice(cursor, end)
      pos = end
    }
  }
  function content(nodes: any, id: string) {
    if (!Array.isArray(nodes)) return
    let group: Run[] = []
    for (const part of nodes) {
      if (part.type === 'text' && typeof part.text === 'string') group.push(part)
      else {
        scan(group, id)
        group = []
        if (part.type === 'link') content(part.content, id)
      }
    }
    scan(group, id)
    if (replacement !== undefined)
      for (let j = nodes.length - 1; j >= 0; j--) {
        const part = nodes[j]
        if ((part.type === 'text' && part.text === '') || (part.type === 'link' && part.content.length === 0))
          nodes.splice(j, 1)
      }
  }
  walkBlocks(blocks, (b) => {
    if (b.type === 'codeBlock' && !opts.code) return
    if (b.content?.type === 'tableContent') {
      for (const row of b.content.rows)
        for (const cell of row.cells) content(Array.isArray(cell) ? cell : cell.content, b.id!)
    } else content(b.content, b.id!)
  })
  return hits
}
