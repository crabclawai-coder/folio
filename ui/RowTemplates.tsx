import { useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Ellipsis,
  FileText,
  LayoutTemplate,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { defaultChoice, templateSetting, type RowChoice } from '../core/templates'
import type { Page, Summary, Values, View } from '../core/types'
import { Btn, IconOf, Pop, Row, run, useApp } from './common'

type Project = Summary | Page

export function rowInput(
  db: Project,
  pages: Summary[],
  view?: View,
  props?: Values,
  title?: string,
  choice?: Summary | null,
) {
  const candidate = defaultChoice(db.db!, view?.id)
  const selected =
    choice === undefined
      ? pages.find((p) => p.template && p.id === candidate && p.parent === db.id && !p.trashed)
      : choice
  const fromTemplate: RowChoice = {
    view: view?.id,
    expected: db.rev,
    template: selected?.id ?? null,
    templateRevision: selected?.rev,
    props,
    title: title || undefined,
  }
  return { parent: db.id, fromTemplate }
}
export function NewRowMenu({
  db,
  view,
  templates,
  add,
}: {
  db: Project
  view: View
  templates: Summary[]
  add: (template?: Summary | null) => Promise<Page>
}) {
  const active = defaultChoice(db.db!, view.id)
  const current = templates.find((t) => t.id === active)
  return (
    <div className="new-row-menu">
      <Btn
        className="primary"
        title={current ? 'New from ' + (current.title || 'Untitled') : 'New page'}
        onClick={() => add()}
      >
        New
      </Btn>
      <Pop className="primary square" trigger={<ChevronDown size={13} />} label="Row templates" width={300}>
        {(close) => <Options {...{ db, view, templates, add, close, active: current?.id ?? null }} />}
      </Pop>
    </div>
  )
}
function Options({
  db,
  view,
  templates,
  add,
  close,
  active,
}: {
  db: Project
  view: View
  templates: Summary[]
  add: (template?: Summary | null) => Promise<Page>
  close: () => void
  active: string | null
}) {
  const { create, update, nav, act, toast } = useApp()
  const [selected, select] = useState<Summary | null | undefined>(undefined)
  const choose = (p: Summary | null) => {
    close()
    void add(p)
  }
  const save = async (scope: 'view' | 'database' | 'inherit') => {
    const next = templateSetting(
      db,
      templates,
      scope === 'inherit' ? null : (selected?.id ?? null),
      scope === 'database' ? undefined : view.id,
      scope === 'inherit',
    )
    close()
    await update(db.id, { db: next }, db.rev)
    toast(
      scope === 'database'
        ? 'Database default updated'
        : scope === 'view'
          ? 'View default updated'
          : 'Using database default',
    )
  }
  if (selected !== undefined) {
    const key = selected?.id ?? null
    return (
      <>
        <Row icon={ArrowLeft} onClick={() => select(undefined)}>
          {selected ? selected.title || 'Untitled' : 'Empty page'}
        </Row>
        <hr />
        {selected && (
          <>
            <Row
              icon={Pencil}
              onClick={() => {
                close()
                void nav(selected.id)
              }}
            >
              Edit template
            </Row>
            <Row
              icon={Copy}
              onClick={() => {
                close()
                void create({
                  parent: db.id,
                  fromTemplate: {
                    expected: db.rev,
                    template: selected.id,
                    templateRevision: selected.rev,
                    copyAsTemplate: true,
                  },
                })
              }}
            >
              Duplicate template
            </Row>
            <hr />
          </>
        )}
        <Row active={view.defaultTemplate === key} onClick={() => save('view')}>
          Set as default for this view
        </Row>
        <Row active={(db.db!.defaultTemplate ?? null) === key} onClick={() => save('database')}>
          Set as database default
        </Row>
        {view.defaultTemplate !== undefined && (
          <Row icon={RotateCcw} onClick={() => save('inherit')}>
            Use database default in this view
          </Row>
        )}
        <p className="template-help">
          A view’s own default takes priority. Changing a default leaves existing rows untouched.
        </p>
        {selected && (
          <>
            <hr />
            <Row
              icon={Trash2}
              className="danger"
              disabled={selected.locked}
              onClick={() => {
                close()
                void act('trash', selected.id)
              }}
            >
              Move template to bin
            </Row>
          </>
        )}
      </>
    )
  }
  const line = (t: Summary | null) => {
    const name = t ? t.title || 'Untitled' : 'Empty page',
      key = t?.id ?? null
    return (
      <div key={key || 'blank'} className="template-line">
        <button className="row" onClick={() => choose(t)} aria-label={name}>
          {t ? <IconOf p={t} /> : <FileText size={16} />}
          <span className="grow truncate">{name}</span>
          {active === key && (
            <span className="template-badge">
              <Check size={12} />
              Default
            </span>
          )}
        </button>
        <Btn icon={Ellipsis} size={16} label={'Options for ' + name} onClick={() => select(t)} />
      </div>
    )
  }
  return (
    <>
      <div className="template-label truncate">Templates for {db.title || 'Untitled database'}</div>
      {line(null)}
      {templates.map(line)}
      <hr />
      <Row
        icon={Plus}
        onClick={() => {
          close()
          void create({ parent: db.id, template: true, title: 'New template' })
        }}
      >
        New template
      </Row>
    </>
  )
}
export function TemplateBar({ p }: { p: Page }) {
  const { byId, nav } = useApp()
  const db = p.parent ? byId.get(p.parent) : undefined
  return (
    <div className="template-hint">
      <LayoutTemplate size={16} />
      <div className="grow">
        Editing a reusable template
        {db?.db && (
          <div className="template-tokens">
            Use {'{{today}}'}, {'{{tomorrow}}'}, {'{{yesterday}}'} or {'{{me}}'} in titles and text. Linked
            rows will be reused.
          </div>
        )}
      </div>
      {db?.db && (
        <Btn className="border" onClick={() => nav(db.id)}>
          Back to database
        </Btn>
      )}
    </div>
  )
}
export function FillRow({ p }: { p: Page }) {
  const { byId, pages, flush, reload, toast } = useApp()
  const db = p.parent ? byId.get(p.parent) : undefined
  const entries = pages.filter((q) => q.template && q.parent === p.parent && q.kind === 'row')
  if (!db?.db || db.locked || !entries.length || p.template) return null
  const apply = async (t: Summary) => {
    await flush()
    const fresh = await run<Page>('get', { id: p.id })
    if (fresh.rev !== p.rev) {
      toast('The row changed. Check it and choose the template again.')
      return
    }
    const choice: RowChoice = {
      expected: db.rev,
      template: t.id,
      templateRevision: t.rev,
      existing: { id: p.id, rev: p.rev },
    }
    await run('applyTemplate', { parent: db.id, choice })
    await reload()
    toast('Template added to this row')
  }
  return (
    <Pop
      label="Use a row template"
      plain
      className="btn"
      width={290}
      align="left"
      trigger={
        <>
          <LayoutTemplate size={16} />
          Use a template
        </>
      }
    >
      {(close) => (
        <>
          <div className="template-label">Add to this row</div>
          <p className="template-help">
            Keep your title and filled properties. Copy the template’s contents and subpages into this empty
            row.
          </p>
          {entries.map((t) => (
            <Row
              key={t.id}
              onClick={() => {
                close()
                void apply(t)
              }}
            >
              {t.title || 'Untitled'}
            </Row>
          ))}
        </>
      )}
    </Pop>
  )
}
