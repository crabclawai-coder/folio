import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-ai-views-'))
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
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const project = await ui('create', {
    kind: 'database',
    title: 'Site visits',
    markdown: 'Outside view text',
    db: {
      title: 'Site',
      fields: [
        { name: 'Status', type: 'status', options: ['Upcoming', 'Done'] },
        { name: 'Room', type: 'text' },
        { name: 'Private notes', type: 'text' },
      ],
      views: [
        { id: 'full', type: 'table', name: 'Everything' },
        {
          id: 'next',
          type: 'list',
          name: 'Scheduled',
          filters: [{ field: 'Status', op: 'is', value: 'Upcoming' }],
          visible: ['Status', 'Room'],
        },
      ],
    },
  })
  const yes = await ui('create', {
    parent: project.id,
    title: 'Lakeside',
    props: { Room: '5831', 'Private notes': 'Omitted field' },
  })
  const no = await ui('create', {
    parent: project.id,
    title: 'Excluded visit',
    props: { Status: 'Done', Room: '1642' },
  })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(project.id)
  await page.locator('.view-tabs').waitFor()
  await page.locator('aside nav button').filter({ hasText: 'Ask Glimmer' }).click()
  const input = page.getByRole('textbox', { name: 'Ask Glimmer' })
  const question =
    'Which room is scheduled for the Lakeside visit? Reply only with the digits from the Room field.'
  await input.fill(question)
  await click('Choose sources')
  const picker = page.getByRole('dialog', { name: 'Choose sources' })
  await picker.getByRole('button', { name: 'Views', exact: true }).click()
  await picker.locator('.source-choice').filter({ hasText: 'Scheduled' }).click()
  assert.equal(await picker.locator('.picked-sources button').count(), 1)
  await click('Use sources')
  await click('Preview sources')
  const text = await page.locator('.evidence-text').textContent()
  assert.match(text, /Lakeside/)
  assert.match(text, /5831/)
  assert.doesNotMatch(text, /Outside view|Omitted field|Excluded visit|1642|Private notes/)
  await page.screenshot({ path: 'build/sources-review.png' })
  await click('Open rows')
  assert.equal(await page.locator('.evidence-rows button').count(), 1)
  await click('Done')
  assert.equal(await input.inputValue(), question)
  assert.equal(await page.locator('.exchange').count(), 0)
  if (process.env.FOLIO_AI === '1') {
    await click('Send')
    await page.locator('.ai-working').waitFor()
    await page.waitForFunction(() => document.querySelector('.exchange p,.side-panel .danger'), null, {
      timeout: 350000,
    })
    assert.equal(await page.locator('.side-panel .danger').count(), 0)
    const answer = await page.locator('.exchange p').textContent()
    assert.ok(answer.includes('5831') && !answer.includes('1642'))
    await click('Inspect source 1')
    assert.equal(await page.locator('.evidence-text').textContent(), text)
    await click('Done')
    await page.locator('.exchange .source').first().click()
    await page.locator('.view-tabs .current[title="Scheduled"]').waitFor()
    await click('Save chat')
    await click('Open chat')
    const link = page.locator('.bn-editor a[href*="?v=next"]')
    await link.first().waitFor()
    console.log(
      'On-device answer and displayed excerpt matched the selected saved view. The saved chat retained the view link.',
    )
  }
  assert.equal((await ui('get', { id: yes.id })).rev, yes.rev)
  assert.equal((await ui('get', { id: no.id })).rev, no.rev)
  assert.deepEqual(errors, [])
  console.log('View-only excerpt, row links, hidden fields and unchanged draft passed')
} catch (e) {
  await page.screenshot({ path: 'build/evidence-failure.png' }).catch(() => {})
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
