import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-writing-skill-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([o, a]) => window.folio.run(o, a), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const errors = []

const select = (title) => page.locator('aside .tree').filter({ hasText: title }).first().click()
try {
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const p = await ui('create', {
    title: 'Find the room',
    markdown: 'Read the selected page. Reply with the room number for the workshop and nothing else.',
  })
  const note = await ui('create', {
    title: 'Site visit',
    markdown: 'The workshop will take place in room 4732. Meet at reception.',
  })
  await page.reload()
  await select('Find the room')
  await click('Page options')
  await click('Use as AI skill')
  await page.getByLabel('When to use this skill').fill('Before travelling to the venue')
  await page.getByText('Review instructions').click()
  await page.locator('pre').filter({ hasText: 'Read the selected page' }).waitFor()
  await click('Save skill')
  await page.locator('.skill-marker').waitFor()
  const saved = await ui('get', { id: p.id })
  assert.ok(saved.skill.enabled)
  assert.equal(saved.skill.connected, false)
  await select('Site visit')
  await page.locator('aside nav button').filter({ hasText: 'Ask Glimmer' }).click()
  const compose = page.getByRole('textbox', { name: 'Ask Glimmer' })
  await compose.fill('Use the supplied page only.')
  await click('Choose a skill')
  await page.locator('.skill-row .grow').filter({ hasText: p.title }).click()
  await page.locator('pre.skill-view').filter({ hasText: 'room number' }).waitFor()
  await click('Use this skill')
  await click('Remove selected skill')
  assert.equal(await compose.inputValue(), 'Use the supplied page only.')
  await click('Choose a skill')
  await page.locator('.skill-row .grow').first().click()
  await click('Use this skill')
  await compose.fill('')
  assert.equal(
    await page.getByRole('button', { name: 'Send', exact: true }).isEnabled(),
    !!(await ui('index')).ai,
  )
  assert.equal(await page.locator('.exchange').count(), 0)
  if (process.env.FOLIO_AI === '1') {
    await click('Send')
    await page.locator('.ai-working').waitFor()
    await page.waitForFunction(() => document.querySelector('.exchange p,.side-panel .danger'), null, {
      timeout: 350000,
    })
    assert.equal(await page.locator('.side-panel .danger').count(), 0)
    assert.ok((await page.locator('.exchange p').first().textContent()).includes('4732'))
    await page.getByText('Skill · Find the room').waitFor()
    assert.equal(await page.locator('.exchange .source').count(), 2)
    await page.getByRole('button', { name: 'Choose a skill', exact: true }).waitFor()
    console.log(
      'Glimmer used the approved instructions and extracted the correct detail from a synthetic page.',
    )
  }
  await click('Close panel')
  assert.equal((await ui('get', { id: note.id })).rev, 1)
  await page.locator('.bn-editor').first().click()
  await page.keyboard.press('Meta+ArrowRight')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/skill')
  await page.getByText('Use AI skill', { exact: true }).first().waitFor()
  await page.keyboard.press('Enter')
  await page.locator('.skill-row .grow').first().click()
  await click('Use this skill')
  await page.getByRole('button', { name: 'Remove selected skill' }).waitFor()
  await click('Close panel')
  await select('Find the room')
  await click('Writing skill')
  await page.getByLabel('List for Codex', { exact: false }).check()
  await click('Save changes')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  assert.ok((await ui('get', { id: p.id })).skill.connected)
  await click('Writing skill')
  await click('Turn back into page')
  await page.locator('.skill-marker').waitFor({ state: 'detached' })
  const after = await ui('get', { id: p.id })
  assert.equal(after.skill, undefined)
  assert.deepEqual(saved.blocks, after.blocks)
  assert.deepEqual(errors, [])
  console.log('Create, select, preview, slash menu, connection settings and safe conversion passed')
} catch (e) {
  await page.screenshot({ path: 'build/skill-error.png' })
  console.log(errors)
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
