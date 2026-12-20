import test from 'node:test'
import assert from 'node:assert/strict'
import { editPassage, locateBlock } from '../core/content'
import { blocksText, editBlock, parseMarkdown } from '../core/blocks'

test('format and replace one passage within existing rich text, and reject uncertain edits before changing anything', () => {
  const items = parseMarkdown('Start **bold text** and finish with [this link](https://example.org).')
  const id = items[0].id
  editPassage(items, { quote: 'text and finish', replacement: 'revised' })
  assert.equal(blocksText(items), 'Start bold revised with this link.')
  assert.equal(blocksText(items, true).includes('[this link](https://example.org)'), true)
  editPassage(items, { quote: 'Start', styles: { italic: true } })
  assert.match(blocksText(items, true), /\*Start\*/)
  editPassage(items, { quote: 'link', href: 'https://example.net' })
  assert.match(blocksText(items, true), /\[link\]\(https:\/\/example.net\)/)
  assert.equal(items[0].id, id)
  const before = structuredClone(items)
  assert.throws(() => editPassage(items, { quote: 'with this', replacement: 'now' }), /link boundary/)
  assert.throws(() => editPassage(items, { quote: 'Start', href: 'file:///etc/passwd' }), /local address/)
  assert.throws(() => editPassage(items, { quote: 'no match', replacement: 'yes' }), /unique/)
  assert.deepEqual(before, items)
})
test('table cells and repeat passages are scoped to a precise block', () => {
  const items = parseMarkdown(
    'Repeated\n\nRepeated\n\n| Name | City |\n| ---- | ---- |\n| Sam | **New** York |',
  )
  assert.throws(() => editPassage(items, { quote: 'Repeated', replacement: 'Changed' }), /unique/)
  editPassage(items, { block: items[0].id, quote: 'Repeated', replacement: 'Changed' })
  editPassage(items, { quote: 'New York', replacement: 'Leeds' })
  assert.equal(blocksText(items), 'Changed\nRepeated\nName · City\nSam · Leeds')
})
test('block replacement preserves the original anchor and existing sub-items', () => {
  const items = parseMarkdown('- First\n    - Child')
  const id = items[0].id!,
    kid = items[0].children![0].id!
  editBlock(items, id, 'replace', parseMarkdown('- Second'))
  assert.equal(locateBlock(items, id).item.children![0].id, kid)
})
