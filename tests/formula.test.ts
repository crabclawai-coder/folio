import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Workspace } from '../core/store'
import { formula, renameFormula } from '../core/formula'
import { newDatabase } from '../core/types'

const calc = (s: string) => formula(s, () => null)

test('formula grammar supports arithmetic, conditions, lists, nested bindings and aggregation', () => {
  assert.equal(calc('2 ^ 3 ^ 2'), 512)
  assert.equal(calc('if(false, 1 / 0, 8 * 2)'), 16)
  assert.equal(calc('ifs(false, 0, true, 1, 1 / 0)'), 1)
  assert.equal(calc('true || 1/0'), true)
  assert.equal(calc('1 > 3 ? 0 : true ? 2 : 1 / 0'), 2)
  assert.equal(calc('not false and true'), true)
  assert.equal(calc('lets(rate, 1.25, hours, 4, rate * hours)'), 5)
  assert.equal(calc('[1, 2, 3, 4].filter(current > 1).map(current * index).sum()'), 11)
  assert.equal(calc('mean([1, 2, 3, 4])'), 2.5)
  assert.equal(calc('median(3, 1, 4, 2)'), 2.5)
  assert.deepEqual(calc('[[1,2], [3,4]].flat().reverse()'), ['4', '3', '2', '1'])
  assert.equal(calc('["apple", "pear"].every(current.length() > 3)'), true)
  assert.equal(calc('["apple", "pear"].findIndex(current == "pear")'), 1)
  assert.equal(calc('[].first()'), null)
  assert.equal(calc('concat([3, 2], [1,2]).unique().sort().join(" → ")'), '1 → 2 → 3')
  assert.equal(calc('map([1,2], let(x, current, map([1,2], current*x))).flat().sum()'), 9)
  assert.equal(calc('" Hello, World ".trim().split(", ").last().upper()'), 'WORLD')
  assert.equal(calc('formatNumber(12.5, "gbp", 2)'), '£12.50')
  assert.equal(calc('round(pi() * 3 ^ 2, 2)'), 28.27)
})

test('formula calendar operations use complete months, leap years, date ranges and wall-clock minutes', () => {
  assert.equal(calc('dateAdd("2028-01-31", 1, "months")'), '2028-02-29')
  assert.equal(calc('dateSubtract("2028-02-29T16:30", 1, "years")'), '2027-02-28T16:30')
  assert.equal(calc('dateBetween("2028-02-29", "2028-01-31", "months")'), 1)
  assert.equal(calc('dateBetween("2028-01-31", "2028-02-28", "months")') === 0, true)
  assert.equal(calc('dateBetween("2027-03-29", "2027-03-27", "days")'), 2)
  assert.equal(calc('dateBetween("2027-03-27T14:30", "2027-03-27T14:45", "minutes")'), -15)
  assert.equal(calc('dateAdd("2028-02-28T23:55", 10, "minutes")'), '2028-02-29T00:05:00')
  assert.equal(
    calc('formatDate("2026-12-20T19:20", "dddd D MMMM YYYY [at] HH:mm")'),
    'Sunday 20 December 2026 at 19:20',
  )
  assert.equal(calc('dateRange("2026-12-20", "2026-12-22").dateEnd()'), '2026-12-22')
  assert.equal(calc('dateStart(parseDate("2026-12-20/2026-12-22"))'), '2026-12-20')
  assert.equal(calc('week("2021-01-01")'), 53)
  assert.equal(calc('day("2021-01-03")'), 7)
  assert.equal(calc('timestamp(fromTimestamp(1609459200000))'), 1609459200000)
})

test('unrecognised operations, invalid syntax, excessive nesting and expanding text fail safely', () => {
  for (const expr of [
    'process.exit()',
    'new Date()',
    'constructor("x")',
    'prop("Field").unexpected()',
    '1 +',
    '"x".repeat(1000000)',
    '2 / 0',
    '1e999',
    'if(',
    '1'.repeat(4001),
    '('.repeat(65) + '1' + ')'.repeat(65),
    'let(x, "x".repeat(30000), [x,x,x,x].map(current.repeat(2)))',
  ]) {
    assert.throws(() => calc(expr), expr)
  }
  assert.equal(
    renameFormula('if([A] != "A", prop( \'A\' ), "[A]")', 'A', 'A2'),
    'if(prop("A2") != "A", prop( "A2" ), "[A]")',
  )
})

test('rename keeps templates, rules, buttons, related formulas, totals and row data together', (t) => {
  const db = new Workspace(mkdtempSync(join(tmpdir(), 'folio-formula-')))
  t.after(() => {
    db.close()
    rmSync(db.root, { recursive: true, force: true })
  })
  const schema = newDatabase()
  schema.fields.push(
    { name: 'Hours', type: 'number' },
    { name: 'Duration', type: 'formula', formula: '[Hours] * 60' },
    { name: 'Start', type: 'button', set: { Hours: 1 } },
  )
  schema.rules = [{ id: 'A', trigger: 'change', field: 'Hours', value: 0, enabled: true, set: { Hours: 1 } }]
  schema.templates = [{ name: 'Session', props: { Hours: 2 }, blocks: [] }]
  const work = db.create({ kind: 'database', title: 'Work', db: schema })
  const a = db.create({ parent: work.id, title: 'A', props: { Hours: 3 } })
  const b = db.create({ parent: work.id, title: 'B', props: { Hours: 2 } })
  const tasks = newDatabase()
  tasks.fields.push(
    { name: 'Work', type: 'relation', relation: work.id },
    { name: 'Hours', type: 'number' },
    { name: 'Sum', type: 'rollup', source: 'Work', target: 'Hours', aggregation: 'sum' },
    {
      name: 'Calculated',
      type: 'formula',
      formula: 'prop("Work").map(current.prop("Hours")).sum() + prop("Hours")',
    },
    {
      name: 'Filtered',
      type: 'formula',
      formula: '[Work].filter(current.prop("Hours") >= 3).map(current.name()).join(", ")',
    },
    { name: 'First', type: 'formula', formula: 'prop("Work").first().prop("Hours")' },
  )
  const project = db.create({ kind: 'database', title: 'Projects', db: tasks })
  db.create({ parent: project.id, title: 'Beta', props: { Hours: 2, Work: [a.id, b.id] } })
  const results = () => db.query(project.id).rows[0].properties
  const initial = results()
  assert.equal(initial.Calculated, 7)
  assert.equal(initial.Sum, 5)
  assert.equal(initial.Filtered, 'A')
  assert.equal(initial.First, 3)
  db.update(project.id, { locked: true })
  assert.throws(() => db.renameField(work.id, 'Hours', 'Time', work.rev), /Unlock/)
  assert.equal(db.get(a.id).props.Hours, 3)
  assert.equal(db.get(work.id).rev, work.rev)
  db.update(project.id, { locked: false })
  const saved = db.renameField(work.id, 'Hours', 'Time', work.rev).db!
  assert.equal(saved.templates![0].props.Time, 2)
  assert.equal(saved.rules![0].field, 'Time')
  assert.equal(saved.rules![0].set.Time, 1)
  assert.equal(saved.fields.find((f) => f.name === 'Start')!.set!.Time, 1)
  assert.deepEqual(results(), initial)
  assert.equal(db.get(a.id).props.Time, 3)
  assert.equal(db.query(work.id).rows[0].properties.Duration, 180)
  db.update(a.id, { props: { Time: 0 } })
  assert.equal(results().Calculated, 5)
  assert.equal(results().Sum, 3)
  assert.equal(results().Filtered, '')
})
test('RE2 expressions, capture groups and expression-based sorting work without evaluating scripts', () => {
  assert.equal(calc('test("Blue", "(?i)blue")'), true)
  assert.deepEqual(calc('match("10-20-30","[0-9]+")'), ['10', '20', '30'])
  assert.equal(calc('"20-12".replace("([0-9]+)-([0-9]+)","$2/$1")'), '12/20')
  assert.equal(calc('replaceAll("1 and 2","[0-9]","($&)")'), '(1) and (2)')
  assert.equal(calc('replace("🍏🍎","🍎","🍐")'), '🍏🍐')
  assert.deepEqual(calc('["apple","tea"].sort(current.length())'), ['tea', 'apple'])
  assert.equal(calc('unstyle(style("new","b"))'), 'new')
  assert.throws(() => calc('test("no","(?=x)")'))
  assert.throws(() => calc('replaceAll("a".repeat(20000),"a","aaa")'))
})
