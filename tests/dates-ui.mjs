import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-mention-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const open = (id) =>
  app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    id,
  )
const errors = []
try {
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const p = await ui('create', {
    title: 'Weekly visits',
    markdown:
      'First date [2026-12-10 17:00 (Europe/London)](folio://date/2026-12-10?at=17%3A00&zone=Europe%2FLondon).',
  })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(p.id)
  const links = page.locator('.bn-editor a[href^="folio://date/"]')
  await links.first().click()
  await page.getByRole('dialog', { name: 'Date mention' }).waitFor()
  assert.equal(await page.getByLabel('Mention time').inputValue(), '17:00')
  await page.getByLabel('Remind me in Folio').check()
  await page.getByLabel('Inbox reminder').fill('2020-12-10T14:00')
  await click('Save date')
  await page.locator('.bn-editor a[href*="alert="]').waitFor()
  assert.equal(await links.first().innerText(), '2026-12-10 17:00 (Europe/London)')
  await page.locator('.bn-editor').first().click()
  await page.keyboard.press('Meta+ArrowDown')
  await page.keyboard.press('Enter')
  await page.keyboard.type('@tomorrow')
  await page.getByText('Tomorrow', { exact: true }).first().waitFor()
  await page.keyboard.press('Enter')
  await links.nth(1).waitFor()
  await page.keyboard.press('Enter')
  await page.keyboard.type('/remind')
  await page.getByText('Date or reminder', { exact: true }).first().waitFor()
  await page.keyboard.press('Enter')
  await page.getByLabel('Mention date').fill('2032-08-10')
  await page.getByLabel('Mention time').fill('19:20')
  await page.getByLabel('Inbox reminder').fill('2032-08-10T19:10')
  await page.screenshot({ path: 'build/dates-dialog.png' })
  await click('Insert date')
  await links.nth(2).waitFor()
  assert.match(await links.nth(2).innerText(), /2032/)
  await page.locator('aside nav button').filter({ hasText: 'Inbox' }).first().click()
  const notifications = page.locator('.page-list-line').filter({ hasText: 'Weekly visits' })
  await notifications.first().waitFor()
  assert.equal(await notifications.count(), 1)
  await click('All')
  await notifications.nth(1).waitFor()
  assert.equal(await notifications.count(), 2)
  await notifications.first().getByText('Dismiss').click()
  await page.waitForFunction(() => document.querySelectorAll('.page-list-line').length === 1)
  await notifications.first().getByText('Weekly visits').click()
  await links.nth(2).waitFor()
  assert.equal(await links.count(), 3)
  assert.equal(await page.locator('.bn-editor a[href*="alert="]').count(), 1)
  await links.nth(1).click()
  await page.getByLabel('Mention date').fill('2031-12-31')
  await click('Save date')
  await page.locator('.bn-editor a[href*="2031-12-31"]').waitFor()
  await page.locator('aside nav button').filter({ hasText: 'Calendar' }).first().click()
  const jump = page.getByLabel('Jump to date')
  await jump.fill('2032-08-10')
  const dated = page.locator('.cal-event').filter({ hasText: 'Weekly visits' })
  assert.equal(await dated.count(), 0)
  await page.getByLabel('Include date mentions').check()
  await dated.first().waitFor()
  assert.equal(await dated.count(), 1)
  assert.equal(await dated.first().getAttribute('draggable'), 'false')
  await click('Week')
  await dated.first().waitFor()
  await click('Agenda')
  const rows = page.locator('.agenda-row')
  assert.match(await rows.first().innerText(), /19:20/)
  const filter = page.getByLabel('Filter calendar')
  await filter.fill('no match')
  await page.getByText('Nothing scheduled this month').waitFor()
  await filter.fill('weekly')
  await rows.first().waitFor()
  await page.screenshot({ path: 'build/dates-agenda.png' })
  await rows.first().click()
  await links.nth(2).waitFor()
  assert.equal(await links.count(), 3)
  assert.deepEqual(errors, [])
  console.log(
    'London dates, natural @ mentions, slash reminders, due filtering, disambiguation and editing passed',
  )
} catch (e) {
  await page.screenshot({ path: 'build/dates-failure.png' }).catch(() => {})
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
