import { _electron as electron } from 'playwright'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
const root = mkdtempSync(tmpdir() + '/folio-preview-')
const app = await electron.launch({ args: ['.'], env: { ...process.env, FOLIO_HOME: root } })
try {
  const page = await app.firstWindow({ timeout: 18000 })
  page.on('pageerror', (e) => console.log('Error', e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('Console', m.text().slice(0, 250))
  })
  await page.waitForLoadState('domcontentloaded')
  const call = (op, data) => page.evaluate(([o, a]) => window.folio.run(o, a), [op, data])
  await call('settings', { user: 'Alex', name: 'Alex’s workspace', theme: process.env.THEME || 'light' })
  const db = await call('create', {
    kind: 'database',
    title: 'Project tracker',
    icon: '📊',
    db: {
      title: 'Task',
      fields: [
        { name: 'Status', type: 'status', options: ['Not started', 'In progress', 'Done'] },
        { name: 'Priority', type: 'select', options: ['High', 'Medium', 'Low'] },
        { name: 'Due', type: 'date' },
      ],
      task: true,
      views: [
        'table',
        'board',
        'calendar',
        'gallery',
        'timeline',
        'chart',
        'dashboard',
        'list',
        'map',
        'form',
      ].map((t) => ({
        id: t,
        name: t[0].toUpperCase() + t.slice(1),
        type: t,
        group: ['board', 'chart', 'dashboard'].includes(t) ? 'Status' : undefined,
        date: 'Due',
      })),
    },
  })
  const project = await call('create', {
    title: 'Product launch',
    icon: '🧭',
    cover: 'coast',
    markdown:
      '## Goals for the week\n\nA simple **working space** for planning the winter launch, collecting evidence and making decisions.\n\n- [ ] Schedule the customer review\n- [x] Review release notes\n\n## Milestones\n\n| Project | Status |\n| --- | --- |\n| Mobile | Ready |\n| Desktop | Testing |',
  })
  await call('create', { title: 'Release notes & evidence', icon: '📝' })
  await call('create', { title: 'Local AI', icon: '🤖' })
  await call('create', { title: 'Design library', icon: '🎨' })
  for (const [i, title] of [
    'Finalise the onboarding copy',
    'Review the project brief and milestones',
    'Verify the sign-in flow on mobile',
    'Capture a fresh screenshot for the handover',
    'Book a customer walkthrough',
    'Organise the research notes',
    'Proofread the project update',
  ].entries()) {
    await call('create', {
      parent: db.id,
      title,
      props: {
        Status: i % 2 ? 'In progress' : 'Not started',
        Priority: ['High', 'Medium', 'Low'][i % 3],
        Due: '2026-12-' + (20 + i),
      },
    })
  }
  await call('settings', { recent: [project.id, db.id] })
  await page.reload()
  await page.waitForTimeout(650)
  mkdirSync('test-results', { recursive: true })
  async function snap(name) {
    await page.waitForTimeout(250)
    await page.screenshot({ path: 'test-results/' + name + '.png', scale: 'css' })
  }
  console.log(
    'viewport',
    await page.evaluate(() => [innerWidth, innerHeight]),
    'home',
    await page
      .locator('body')
      .innerText()
      .then((s) => s.slice(0, 140)),
  )
  await snap('home')
  await page.locator('.tree-label').filter({ hasText: 'Product launch' }).click({ timeout: 3000 })
  await snap('editor')
  await page.locator('.tree-label').filter({ hasText: 'Project tracker' }).click({ timeout: 3000 })
  await snap('table')
  await page
    .locator('.view-tabs button')
    .filter({ hasText: /^Board$/ })
    .click({ timeout: 3000 })
  await snap('board')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
