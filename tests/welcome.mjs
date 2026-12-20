import { _electron as electron } from 'playwright'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
const dir = mkdtempSync(join(tmpdir(), 'folio-welcome-'))
try {
  for (const pass of [1, 2]) {
    const app = await electron.launch({
      ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
      env: { ...process.env, FOLIO_HOME: dir, FOLIO_WELCOME: '1' },
    })
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(10000)
      await page.locator('.tree-label').first().waitFor()
      if (pass === 1) {
        await page.locator('.page-title').waitFor()
        assert.equal(await page.locator('.page-title').inputValue(), 'Welcome to Folio')
        await page.getByText('Start writing', { exact: true }).first().waitFor()
        if (process.env.FOLIO_PREVIEW) await page.screenshot({ path: 'build/welcome.png' })
      }
      const index = await page.evaluate(() => window.folio.run('index'))
      assert.equal(index.pages.length, 1)
      assert.equal(index.pages[0].title, 'Welcome to Folio')
      assert.equal(index.comments.length, 0)
      assert.equal(index.pages[0].source, undefined)
      console.log('One welcome page, no external source or discussions, launch', pass)
    } finally {
      await app.close()
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
