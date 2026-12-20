import assert from 'node:assert/strict'
import test from 'node:test'
import {
  blankLayout,
  completeLayout,
  moveProperty,
  visibleLayout,
  renameLayout,
  layoutHasPanel,
  emptyProperty,
} from '../core/layout'
import { newDatabase, type Values } from '../core/types'
test('A layout stores field positions independently of view filters, appends new fields and updates references after a rename', () => {
  const db = newDatabase(true)
  const initial = blankLayout(db)
  const original = structuredClone(db.views)
  const layout = moveProperty(initial, 'Status', 0)
  layout.sections.push({ title: 'Admin', fields: [], panel: true, collapsed: true })
  const next = moveProperty(layout, 'Priority', 2)
  next.hideEmpty = ['Priority']
  db.layout = next
  db.fields.push({ name: 'Extra', type: 'text' })
  const final = completeLayout(db)
  assert.deepEqual(final.pinned, ['Status'])
  assert.deepEqual(final.sections[0].fields, ['Priority'])
  assert.equal(final.primary.at(-1), 'Extra')
  assert.ok(!next.primary.includes('Extra'))
  assert.deepEqual(db.views, original)
  assert.ok(initial.primary.includes('Status'))
  renameLayout(final, 'Priority', 'Rank')
  assert.deepEqual(final.hideEmpty, ['Rank'])
  assert.deepEqual(final.sections[0].fields, ['Rank'])
  assert.ok(layoutHasPanel(final))
  assert.throws(() => completeLayout(db, final), /unknown/)
})
test('Hidden, collapsed, empty, zero and unchecked properties respect field search and show all', () => {
  const values: Values = { Owner: 'Alex', Due: '', Status: false, Tags: [], Priority: 0 }
  const layout = {
    pinned: ['Status'],
    primary: ['Due', 'Priority'],
    sections: [{ title: 'Details', fields: ['Tags'], panel: true, collapsed: true }],
    hidden: ['Owner'],
    hideEmpty: Object.keys(values),
  }
  const get = (k: string) => values[k]
  const visible = visibleLayout(layout, get)
  assert.deepEqual(visible.pinned, ['Status'])
  assert.deepEqual(visible.primary, ['Priority'])
  assert.deepEqual(visibleLayout(layout, get, { panel: true }).sections, [])
  assert.deepEqual(visibleLayout(layout, get, { panel: true, reveal: true }).sections[0].fields, ['Tags'])
  assert.deepEqual(visibleLayout(layout, get, { query: 'OwN' }).primary, ['Owner'])
  assert.deepEqual(visibleLayout(layout, get, { query: 'taGs' }).primary, ['Tags'])
  assert.deepEqual(visibleLayout(layout, get, { reveal: true }).hidden, ['Owner'])
  assert.ok(emptyProperty(null) && !emptyProperty(0) && !emptyProperty(false))
})
test('Reject duplicates, missing fields, invalid section names and too many pins', () => {
  const db = newDatabase(true),
    spec = blankLayout(db)
  assert.throws(() => completeLayout(db, { ...spec, hidden: ['Status'] }), /only once/)
  assert.throws(() => completeLayout(db, { ...spec, hideEmpty: ['Missing'] }), /empty/)
  assert.throws(() => completeLayout(db, { ...spec, sections: [{ title: '', fields: [] }] }), /section/)
  assert.throws(
    () =>
      completeLayout(db, {
        ...spec,
        sections: [
          { title: 'One', fields: [] },
          { title: ' one', fields: [] },
        ],
      }),
    /different/,
  )
  assert.throws(() => completeLayout(db, { ...spec, pinned: Array(16).fill('Title') }), /15/)
  assert.deepEqual(moveProperty(spec, 'Status', 1, 'Due').primary.slice(0, 3), ['Priority', 'Status', 'Due'])
})
