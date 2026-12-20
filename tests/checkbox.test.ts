import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMarkdown, blocksText } from '../core/blocks'
test('Tight and loose Markdown tasks have just one checkbox', () => {
  for (const join of ['\n', '\n\n']) {
    const list = parseMarkdown('- [ ] Start' + join + '- [x] **Done**')
    assert.deepEqual(
      list.map((b) => b.props?.checked),
      [false, true],
    )
    assert.deepEqual(
      list.map((b) => blocksText([b], true)),
      ['- [ ] Start', '- [x] **Done**'],
    )
  }
})
