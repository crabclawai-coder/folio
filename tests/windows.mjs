import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-windows-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const errors = []
const observe = (p) => {
  p.setDefaultTimeout(9000)
  p.on('pageerror', (e) => errors.push(e.message))
  return p
}
const first = observe(await app.firstWindow())
const ui = (p, op, a = {}) => p.evaluate(([op, a]) => window.folio.run(op, a), [op, a])
const click = (p, name) => p.getByRole('button', { name, exact: true }).first().click()
const title = (p, name) => p.waitForFunction((t) => document.querySelector('.page-title')?.value === t, name)
const tree = (p, name) => p.locator('aside .tree-label').filter({ hasText: name }).first()
const nextPage = async (launch) => {
  const next = app.waitForEvent('window', { timeout: 9000 })
  await launch()
  return observe(await next)
}
const menu = async (name) =>
  app.evaluate(({ Menu }, name) => {
    const item = Menu.getApplicationMenu()
      .items.find((t) => t.label === 'File')
      .submenu.items.find((i) => i.label === name)
    if (!item) throw Error('Missing menu item')
    item.click()
  }, name)
let closed = false
try {
  await first.locator('.home-view').waitFor()
  const p = await ui(first, 'create', { title: 'Brief', markdown: 'Original body' })
  const other = await ui(first, 'create', { title: 'Calendar notes' })
  await first.reload()
  await tree(first, 'Brief').click()
  await title(first, 'Brief')
  const second = await nextPage(() => tree(first, 'Calendar notes').click({ modifiers: ['Shift', 'Alt'] }))
  await title(second, 'Calendar notes')
  const two = (await ui(second, 'index')).prefs.recent
  assert.ok(two.includes(other.id) && two.includes(p.id))
  assert.equal(await first.locator('.page-title').inputValue(), 'Brief')
  await first.locator('.page-title').fill('First draft')
  await second.locator('.page-title').fill('Second draft')
  await first.waitForFunction(() => document.querySelector('.saved')?.textContent?.includes('Saved'))
  await second.waitForFunction(() => document.querySelector('.saved')?.textContent?.includes('Saved'))
  assert.equal((await ui(first, 'get', { id: other.id })).title, 'Second draft')
  assert.equal((await ui(second, 'get', { id: p.id })).title, 'First draft')
  await click(first, 'Page options')
  const third = await nextPage(() => click(first, 'Open in new window'))
  await title(third, 'First draft')
  await first.locator('.page-title').fill('Revised brief')
  await title(third, 'Revised brief')
  // Same page open twice. A more recent revision must survive a conflicting editor and a native quit.
  await third.locator('.page-title').fill('In progress')
  const latest = await ui(first, 'get', { id: p.id })
  await ui(first, 'update', { id: p.id, patch: { title: 'Edited elsewhere' }, rev: latest.rev })
  await third.getByText('Your edits need attention', { exact: true }).waitFor()
  await app.evaluate(({ app }) => {
    app.quit()
  })
  await third.getByRole('button', { name: 'Save my edits as a new page' }).waitFor()
  for (const window of [first, second, third]) await window.waitForFunction(() => !document.body.inert)
  assert.equal(app.windows().length, 3)
  await click(third, 'Save my edits as a new page')
  await third.waitForFunction(() => document.querySelector('.page-title')?.value.includes('recovered'))
  assert.equal((await ui(first, 'get', { id: p.id })).title, 'Edited elsewhere')
  const rescue = (await ui(first, 'index')).pages.find((p) => p.title.includes('recovered'))
  assert.ok(rescue?.title.includes('In progress'))
  const end = third.waitForEvent('close')
  await ui(third, 'close').catch(() => {})
  await end
  assert.equal(app.windows().length, 2)
  const fourth = await nextPage(() => menu('New window'))
  await fourth.locator('.home-view').waitFor()
  await assert.rejects(() => ui(fourth, 'newWindow', { id: 'https://example.invalid' }), /local page/)
  assert.equal(app.windows().length, 3)
  await title(first, 'Edited elsewhere')
  await first.locator('.page-title').fill('Ready to share')
  await second.locator('.page-title').fill('Notes saved on quit')
  const quit = app.waitForEvent('close', { timeout: 10000 })
  await app
    .evaluate(({ app }) => {
      app.quit()
    })
    .catch(() => {})
  await quit
  closed = true
  assert.deepEqual(errors, [])
  const db = new DatabaseSync(join(root, 'workspace.sqlite'), { readOnly: true })
  const read = (id) => JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(id).data)
  try {
    assert.equal(read(p.id).title, 'Ready to share')
    assert.equal(read(other.id).title, 'Notes saved on quit')
    assert.equal(read(rescue.id).title, rescue.title)
  } finally {
    db.close()
  }
  console.log(
    'Window isolation, recents, simultaneous editing, refresh, conflict recovery, cancelled quit and full quit passed',
  )
} catch (e) {
  for (const [i, p] of app.windows().entries())
    await p.screenshot({ path: 'build/windows-error-' + i + '.png' }).catch(() => {})
  throw e
} finally {
  if (!closed) await app.evaluate(({ app }) => app.exit(1)).catch(() => {})
  await app.close().catch(() => {})
  rmSync(root, { recursive: true, force: true })
}
