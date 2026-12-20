import { useState, useRef, useMemo } from 'react'
import { calculator } from '../core/compute'
import { parseFormula } from '../core/formula'
import { stringValue, type Page, type Summary, type Field } from '../core/types'
import { Btn, FieldLabel, Pop, Row, useApp } from './common'
const library = [
  ['Conditions', 'if(true, "Yes", "No")'],
  ['Multiple conditions', 'ifs(false, "One", true, "Two", "Other")'],
  ['Date difference', 'dateBetween(today(), parseDate("2026-01-01"), "days")'],
  ['End of a range', 'dateEnd(dateRange(today(), dateAdd(today(), 7, "days")))'],
  ['Format a date', 'formatDate(today(), "ddd D MMM YYYY")'],
  ['Sum related values', 'prop("Items").map(current.prop("Hours")).sum()'],
  ['List titles', 'prop("Items").map(current.name()).join(", ")'],
  ['Filter a list', '[1, 2, 3].filter(current > 1)'],
  ['Find numbers', 'match("Order 42", "[0-9]+")'],
  ['Replace a pattern', 'replaceAll("red blue", "[ ]+", "-")'],
  ['Sort by length', '["yellow", "red"].sort(current.length())'],
  ['Currency', 'formatNumber(12.50, "gbp", 2)'],
  ['Round to two places', 'round(10 / 3, 2)'],
  ['Local variable', 'let(hours, 8, hours * 5)'],
]
export function FormulaPreview({
  db,
  field,
  change,
}: {
  db: Page | Summary
  field: Field
  change: (formula: string) => void
}) {
  const { pages } = useApp()
  const input = useRef<HTMLTextAreaElement>(null)
  const [id, select] = useState('')
  const rows = useMemo(
    () => pages.filter((x) => x.parent === db.id && !x.trashed && !x.template),
    [pages, db.id],
  )
  const calc = useMemo(() => calculator(pages), [pages])
  const row = rows.find((r) => r.id === id) || rows[0]
  const source = field.formula || ''
  let error = '',
    preview = ''
  try {
    if (source) {
      parseFormula(source)
      if (row) {
        const result = calc.calculate(row, source)
        preview = stringValue(result) || 'Empty'
      }
    }
  } catch (err) {
    error = (err as Error).message
  }
  const insert = (s: string) => {
    if (!input.current) return
    const { selectionStart: start, selectionEnd: end } = input.current
    change(source.slice(0, start) + s + source.slice(end))
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(start + s.length, start + s.length)
    })
  }
  return (
    <div className="formula-panel">
      <FieldLabel label="Formula">
        <textarea
          aria-label="Formula"
          spellCheck={false}
          ref={input}
          rows={4}
          value={source}
          placeholder={'if([Done], "Complete", "Open")'}
          onChange={(e) => change(e.target.value)}
        />
      </FieldLabel>
      <div className="row-actions">
        <Pop trigger="Insert property" align="left">
          {(close) => (
            <>
              {[db.db!.title, ...db.db!.fields.map((x) => x.name)]
                .filter((n) => n !== field.name)
                .map((n) => (
                  <Row
                    key={n}
                    onClick={() => {
                      insert('prop(' + JSON.stringify(n) + ')')
                      close()
                    }}
                  >
                    {n}
                  </Row>
                ))}
            </>
          )}
        </Pop>
        <Pop trigger="Examples" align="left" width={262}>
          {(close) => (
            <>
              {library.map(([name, formula]) => (
                <Row
                  key={name}
                  onClick={() => {
                    insert(formula)
                    close()
                  }}
                >
                  {name}
                </Row>
              ))}
            </>
          )}
        </Pop>
        <span className="spacer" />
        {source && (
          <Btn className="subtle" onClick={() => change('')}>
            Clear
          </Btn>
        )}
      </div>
      <div className="formula-preview">
        <div className="row-actions">
          <strong>Preview</strong>
          {row && (
            <select aria-label="Preview row" value={row.id} onChange={(e) => select(e.target.value)}>
              {rows.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title || 'Untitled'}
                </option>
              ))}
            </select>
          )}
        </div>
        <output role="status" className={error ? 'danger' : ''}>
          {error ||
            preview ||
            (!row ? 'Add a row to preview a result.' : 'Enter a formula to see its result.')}
        </output>
      </div>
    </div>
  )
}
