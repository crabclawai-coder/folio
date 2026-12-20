import { _electron as electron } from 'playwright'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
const root = mkdtempSync(join(tmpdir(), 'folio-updates-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(30000)
  await page.locator('.home-view').waitFor()
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const live = process.argv.includes('--live')
  if (!live)
    await app.evaluate(() => {
      globalThis.fetch = async () => new Response('{"payload":"wrong","signature":"invalid"}')
    })
  await click('Settings')
  await click('Check for Updates…')
  const panel = page.getByRole('dialog', { name: 'Folio updates' })
  const result = live ? 'Folio is up to date' : 'Folio could not verify the release signature.'
  await panel.getByText(result, { exact: true }).waitFor()
  assert.equal(await panel.getByText('Install and restart').count(), 0)
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()
      .items[0].submenu.items.find((item) => item.label === 'Check for Updates…')
      .click(),
  )
  await panel.getByText(result, { exact: true }).waitFor()
  console.log('Settings and menu both passed.', result)
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
