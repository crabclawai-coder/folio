import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-planning-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const errors = []
const view = (name) => page.locator('.view-tabs button[title="' + name + '"]').click()
const d = new Date()
const stamp = (day) =>
  d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0')
try {
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const db = await ui('create', {
    title: 'Schedule',
    kind: 'database',
    db: {
      title: 'Name',
      fields: [{ name: 'Due', type: 'date' }],
      views: ['Table', 'Calendar', 'Timeline'].map((name) => ({
        name,
        id: name.toLowerCase(),
        type: name.toLowerCase(),
        date: 'Due',
      })),
    },
  })
  const item = await ui('create', { title: 'Travelling', parent: db.id, props: { Due: stamp(5) } })
  const waitDue = async (value) =>
    page.waitForFunction(
      async ([id, value]) => (await window.folio.run('get', { id })).props.Due === value,
      [item.id, value],
    )
  await page.reload()
  await page.locator('.home-view').waitFor()
  await app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    db.id,
  )
  await page.locator('.date-label').first().click()
  await page.locator('.date-menu input[type=checkbox]').first().check()
  await click('Choose ' + stamp(7))
  await page.locator('.date-menu input[type=checkbox]').last().check()
  await page.getByLabel('Start time', { exact: true }).fill('09:30')
  await page.getByLabel('End time', { exact: true }).fill('18:30')
  await click('Apply')
  const range = (a, b) => stamp(a) + 'T09:30/' + stamp(b) + 'T18:30'
  await waitDue(range(5, 7))
  await view('Calendar')
  const dates = page.locator('.cal-event')
  await dates.first().waitFor()
  assert.equal(await dates.count(), 3)
  await dates
    .nth(1)
    .dragTo(page.locator('.day').filter({ has: page.locator('button[title="Add on ' + stamp(9) + '"]') }))
  await waitDue(range(8, 10))
  console.log('Date and time editor, multi-day calendar and drag from middle passed')
  await view('Timeline')
  const bar = page.locator('.time-bar')
  await bar.waitFor()
  await bar.press('Shift+ArrowRight')
  await waitDue(range(8, 11))
  await bar.press('Alt+ArrowLeft')
  await waitDue(range(7, 11))
  await bar.press('ArrowRight')
  await waitDue(range(8, 12))
  const drag = async (selector, days) => {
    const bounds = await selector.boundingBox()
    const pixels = await page
      .locator('.time-days > span')
      .first()
      .evaluate((s) => s.getBoundingClientRect().width)
    const x = bounds.x + bounds.width / 2,
      y = bounds.y + bounds.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + days * pixels, y, { steps: 7 })
    await page.mouse.up()
  }
  await drag(bar.locator('i[data-side="end"]'), 2)
  await waitDue(range(8, 14))
  await drag(bar, 1)
  await waitDue(range(9, 15))
  await page.locator('.time-bar[title^="' + stamp(9) + '"]').waitFor()
  for (const unit of ['week', 'quarter', 'year', 'month']) {
    await page.getByLabel('Time scale').selectOption(unit)
    assert.equal(await page.locator('.time-bar,.time-jump').count(), 1)
  }
  await click('Hide titles')
  await click('Show titles')
  await click('Next month')
  await page.locator('.time-jump').click()
  await bar.waitFor()
  await view('Table')
  await page.locator('.date-label').first().click()
  await page.locator('.date-entry input[aria-label="End date"]').fill(stamp(8))
  assert.ok(await page.locator('.date-menu .primary').isDisabled())
  await click('Cancel')
  await waitDue(range(9, 15))
  await page.locator('th button[title="Add property"]').click()
  const modal = page.getByRole('dialog', { name: 'New property' })
  await modal.getByPlaceholder('Property name').fill('Period')
  await modal.locator('select').first().selectOption('formula')
  await modal
    .getByLabel('Formula', { exact: true })
    .fill('dateBetween(dateEnd([Due]), dateStart([Due]), "days")')
  const preview = await modal.locator('output').textContent()
  if (preview !== '6')
    console.log('Unexpected date difference', {
      preview,
      stored: (await ui('get', { id: item.id })).props.Due,
      shown: await page.locator('.date-label').first().textContent(),
      formula: await modal.getByLabel('Formula', { exact: true }).inputValue(),
      current: await modal.locator('output').textContent(),
    })
  assert.equal(preview, '6')
  await modal.getByLabel('Formula', { exact: true }).fill('1 / 0')
  assert.match(await modal.locator('output').textContent(), /finite/)
  await modal.getByLabel('Formula', { exact: true }).fill('')
  await modal.getByRole('button', { name: 'Insert property' }).click()
  await page.locator('.popover .row').filter({ hasText: 'Due' }).click()
  assert.equal(await modal.getByLabel('Formula', { exact: true }).inputValue(), 'prop("Due")')
  await modal
    .getByLabel('Formula', { exact: true })
    .fill('dateBetween(dateEnd([Due]), dateStart([Due]), "days")')
  await modal.getByRole('button', { name: 'Add property', exact: true }).click()
  await page.locator('.db-table span.cell-read').filter({ hasText: '6' }).first().waitFor()
  console.log('Preview, property insertion, calculation error and a saved formula passed')
  assert.deepEqual(errors, [])
  console.log(
    'Timeline move and resize via pointer and keyboard, four scales, jump to item and cancelled edit passed',
  )
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
