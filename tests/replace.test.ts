import { replaceText } from '../core/replace'
import test from 'node:test'
import assert from 'node:assert/strict'
test('Find and replace preserves runs and link destinations, includes cells and excludes code by default', () => {
  const run = (text: string) => ({ type: 'text', text, styles: { bold: true } })
  const blocks: any = [
    {
      id: 'a',
      type: 'paragraph',
      content: [
        run('Cat C'),
        run('AT catch '),
        { type: 'link', href: 'https://example.org/cat', content: [run('cat')] },
      ],
    },
    { id: 'b', type: 'codeBlock', content: [run('cat')] },
    { id: 't', type: 'table', content: { type: 'tableContent', rows: [{ cells: [[run('cat')]] }] } },
  ]
  const query = { query: 'cat', words: true }
  const copy = structuredClone(blocks)
  assert.equal(replaceText(blocks, query).length, 4)
  assert.deepEqual(copy, blocks)
  assert.equal(replaceText(blocks, { ...query, code: true, caseSensitive: true }).length, 3)
  replaceText(blocks, query, 'Dog', [1])
  assert.equal(blocks[0].content[0].text, 'Cat Dog')
  replaceText(blocks, query, 'Fox')
  assert.equal(blocks[0].content[1].text, ' catch ')
  assert.equal(blocks[0].content[2].content[0].text, 'Fox')
  assert.equal(blocks[0].content[2].href, 'https://example.org/cat')
  assert.equal(blocks[1].content[0].text, 'cat')
  assert.equal(blocks[2].content.rows[0].cells[0][0].text, 'Fox')
})
