import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const published = readFileSync('docs/Codex.md', 'utf8')
const commands = published
  .split('\n')
  .filter((s) => s.startsWith('| '))
  .flatMap((s) => [...s.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]))
const toolList = execFileSync(process.execPath, ['dist/folio-cli.cjs', 'tools'], { encoding: 'utf8' })
  .trim()
  .split('\n')
  .map((line) => line.split(/\s+/)[0])
assert.deepEqual(commands.sort(), toolList.sort())
assert.ok(published.includes('Its ' + commands.length + ' tools'))
console.log(commands.length, 'documented tools match the server')
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--disable-background-networking'],
})
try {
  const page = await browser.newPage({
    offline: true,
    serviceWorkers: 'block',
    viewport: { width: 1310, height: 840 },
  })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (!/^(file|data):/.test(r.url())) errors.push('Network attempt')
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 100))
  })
  await page.goto(pathToFileURL(resolve(process.argv[2] || 'docs/Folio.html')).href)
  assert.equal(await page.locator('article').count(), 6)
  assert.ok(
    await page.evaluate(() =>
      Array.from(document.links)
        .filter((link) => link.hash && !link.href.startsWith('https:'))
        .every((a) => !!document.querySelector(a.hash)),
    ),
  )
  assert.equal(await page.locator('img').count(), 4)
  assert.ok(
    await page.evaluate(() =>
      Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0),
    ),
  )
  if (process.env.FOLIO_PREVIEW) await page.screenshot({ path: 'build/guide-preview.png' })
  const search = page.getByLabel('Search guide')
  await search.fill('dependent')
  assert.ok((await page.locator('#matches a').count()) > 0)
  await search.fill('reorder_rows')
  await search.press('Enter')
  await page.waitForURL(/#codex/)
  await search.press('Escape')
  await page.locator('#toc .main').filter({ hasText: 'Import and export' }).click()
  await page.waitForURL(/#migration$/)
  for (const width of [360, 770, 1024, 1450]) {
    await page.setViewportSize({ width, height: 749 })
    assert.ok(
      await page.evaluate(() => document.body.scrollWidth <= window.innerWidth),
      'Check width ' + width,
    )
  }
  assert.deepEqual(errors, [])
  console.log(
    'Guide checked offline in Chrome. All sections, images, internal links, search and four window widths passed.',
  )
} finally {
  await browser.close()
}
