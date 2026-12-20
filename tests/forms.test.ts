import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../core/store'
import { readForm, submitForm, verifyForm, responseData, questionsFor } from '../core/forms'
import { type Database } from '../core/types'

function questions(): Database {
  return {
    title: 'Name',
    fields: [
      { name: 'Area', type: 'select', options: ['Repairs', 'Billing'] },
      { name: 'Cost', type: 'number' },
      { name: 'Follow up', type: 'checkbox' },
      { name: 'Contact', type: 'email' },
      { name: 'Details', type: 'text' },
      { name: 'Restricted', type: 'text' },
      { name: 'Code', type: 'id' },
    ],
    views: [
      {
        id: 'desk',
        name: 'Help desk',
        type: 'form',
        visible: ['Area', 'Cost', 'Follow up', 'Contact', 'Details', 'Code'],
        required: ['Area', 'Cost', 'Contact', 'Restricted', 'Code'],
        form: {
          heading: 'How can we help?',
          questions: [
            { field: 'Name', label: 'Customer' },
            { field: 'Cost', label: 'Total', when: { field: 'Area', is: 'Billing' } },
            { field: 'Contact', when: { field: 'Follow up', is: 'true' } },
            { field: 'Details', presentation: 'long' },
          ],
        },
      },
    ],
  }
}
test('Only active answers go into a form. Zero is an answer, hidden required fields are ignored.', () => {
  const db = questions(),
    view = db.views[0]
  const reply = { Area: 'Repairs', Cost: 450, Restricted: 'ignore', Contact: 'lost' }
  assert.deepEqual(responseData(db, view, '   Alice  ', reply), {
    title: 'Alice',
    props: { Area: 'Repairs' },
  })
  assert.throws(() => responseData(db, view, 'Jane', { Area: 'Billing' }), /Total/)
  assert.throws(() => responseData(db, view, 'Jane', { Area: 'Other' }), /option/)
  assert.throws(
    () => responseData(db, view, 'Jane', { Area: 'Billing', Cost: 0, 'Follow up': true, Contact: 'invalid' }),
    /email/,
  )
  assert.equal(responseData(db, view, 'Jane', { Area: 'Billing', Cost: 0 }).props.Cost, 0)
  assert.equal(questionsFor(db, view).title.label, 'Customer')
  assert.equal(
    questionsFor(db, view).questions.some((q) => q.field === 'Code'),
    false,
  )
  view.visible = ['Cost', 'Area', 'Contact', 'Follow up']
  assert.throws(() => verifyForm(db, view), /above/)
})
test('A submitted form respects the revision, field renames and locked database', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-form-')),
    db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const owner = db.create({ kind: 'database', title: 'Requests', db: questions() })
  assert.throws(() => submitForm(db, owner.id, 'desk', 1, 'Mary', { Area: 'Repairs', Cost: 4 }), /visible/)
  assert.equal(db.children(owner.id).length, 0)
  db.renameField(owner.id, 'Area', 'Department', owner.rev)
  const form = readForm(db, owner.id, 'desk', { Department: 'Billing' })
  assert.equal(form.questions.find((q) => q.field === 'Cost')?.visible, true)
  assert.throws(() => submitForm(db, owner.id, 'desk', 1, 'Mary', { Department: 'Repairs' }), /changed/)
  const page = submitForm(db, owner.id, 'desk', form.rev, 'Mary', { Department: 'Repairs' })
  assert.equal(page.props.Department, 'Repairs')
  const locked = db.update(owner.id, { locked: true }, form.rev)
  assert.throws(
    () => submitForm(db, owner.id, 'desk', locked.rev, 'Joe', { Department: 'Repairs' }),
    /Unlock/,
  )
  assert.equal(db.children(owner.id).length, 1)
})
test('A hidden conditional choice cannot enable a later question, including multi-select', () => {
  const db = questions(),
    view = db.views[0]
  db.fields.push({ name: 'Tags', type: 'multi_select', options: ['New', 'Urgent'] })
  view.visible = ['Area', 'Tags', 'Details']
  view.form!.questions = [
    { field: 'Tags', when: { field: 'Area', is: 'Billing' } },
    { field: 'Details', when: { field: 'Tags', is: 'Urgent' } },
  ]
  const answers = { Area: 'Repairs', Tags: ['Urgent', 'New'], Details: 'draft' }
  assert.deepEqual(
    questionsFor(db, view, answers).questions.map((q) => q.visible),
    [true, false, false],
  )
  assert.deepEqual(
    questionsFor(db, view, { ...answers, Area: 'Billing' }).questions.map((q) => q.visible),
    [true, true, true],
  )
})
