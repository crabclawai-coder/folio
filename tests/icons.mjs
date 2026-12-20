import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-icon-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([o, a]) => window.folio.run(o, a), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
try {
  page.setDefaultTimeout(6000)
  await page.locator('.home-view').waitFor()
  const icons = [
    'symbol:missing-art:purple',
    'symbol:medal:purple',
    'symbol:users:gray',
    'symbol:trophy',
    '👨‍👩‍👧‍👦',
    'a very long description',
    'https://example.invalid/test',
    'symbol:compass:blue',
  ]
  for (const [i, icon] of icons.entries()) {
    const p = await ui('create', {
      title: 'Notebook ' + i + ' with an extra long page title',
      icon,
      favourite: true,
    })
    await app.evaluate(
      ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
      p.id,
    )
    await page.locator('article[data-id="' + p.id + '"]').waitFor()
  }
  await page.reload()
  await page.locator('.tree').first().waitFor()
  for (const width of [960, 1350]) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 720), width)
    const result = await page.locator('aside').evaluate((aside) => {
      const rows = [...aside.querySelectorAll('.tree,.quick-link,.pinned-link')]
      return {
        raw: aside.innerText.includes('symbol:'),
        rows: rows.length,
        bad: rows.filter((row) => {
          const label = row.querySelector('.tree-label,.truncate')
          const icon = row.querySelector('.tree-icon>:first-child') || row.firstElementChild
          return label && icon && icon.getBoundingClientRect().right > label.getBoundingClientRect().left
        }).length,
        scroll:
          aside.querySelector('.side-scroll').scrollWidth - aside.querySelector('.side-scroll').clientWidth,
      }
    })
    console.log(width, result)
    assert.ok(result.rows >= icons.length)
    assert.equal(result.raw, false)
    assert.equal(result.bad, 0)
    assert.ok(result.scroll <= 1)
  }
  assert.equal((await page.locator('.tree .symbol-icon').count()) >= 8, true)
  console.log('Unsupported symbols, tint fallback, joined emoji and narrow sidebar passed')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
