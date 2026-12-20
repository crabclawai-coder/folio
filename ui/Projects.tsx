import { rowInput } from './RowTemplates'
import { useState } from 'react'
import { ArrowUpRight, Check, ChevronRight, GitBranch, Plus, TriangleAlert } from 'lucide-react'
import { projectFields, taskPlan, type ProjectOptions } from '../core/projects'
import { type Summary, type View, type Page } from '../core/types'
import { Btn, FieldLabel, IconOf, Modal, run, useApp } from './common'

const newRelation = '::create-pair::'
export function ProjectSettings({
  project,
  view,
  close,
}: {
  project: Page | Summary
  view: View
  close: () => void
}) {
  const { refresh, flush, toast, reload, doc } = useApp()
  const { parent, dependency, candidates } = projectFields(project)
  const [parentField, setParent] = useState(parent?.name ?? '')
  const [depends, setDepends] = useState(dependency?.name ?? '')
  const [display, show] = useState<View['hierarchy']>(view.hierarchy ?? 'flat')
  const [error, problem] = useState(''),
    [saving, busy] = useState(false)
  const mayNest = ['table', 'list'].includes(view.type)
  const save = async () => {
    if (saving) return
    busy(true)
    try {
      await flush()
      const options: ProjectOptions = {
        parent: parentField === newRelation ? undefined : parentField || null,
        add_parent: parentField === newRelation,
        dependency: depends === newRelation ? undefined : depends || null,
        add_dependency: depends === newRelation,
        hierarchy: mayNest ? (parentField ? display : 'flat') : undefined,
        view_id: view.id,
      }
      await run('project', { id: project.id, rev: project.rev, options })
      if (doc?.id === project.id) await reload()
      else await refresh()
      close()
      toast('Task links updated')
    } catch (e) {
      problem((e as Error).message)
    } finally {
      busy(false)
    }
  }
  const select = (value: string, change: (s: string) => void, label: string) => (
    <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
      <option value="">None</option>
      {candidates.map((f) => (
        <option key={f.name} value={f.name}>
          {f.name}
        </option>
      ))}
      <option value={newRelation}>
        {label === 'Parent property' ? 'Add Parent task and Subtasks' : 'Add Depends on and Unblocks'}
      </option>
    </select>
  )
  return (
    <Modal
      title="Sub-items and dependencies"
      width={476}
      close={close}
      footer={
        <>
          <Btn onClick={close}>Cancel</Btn>
          <Btn className="primary" icon={Check} disabled={saving} onClick={save}>
            Apply
          </Btn>
        </>
      }
    >
      <p>
        Use relations within this database. Each sub-item can have one parent. Dependencies can join several
        tasks.
      </p>
      <FieldLabel label="Parent property">{select(parentField, setParent, 'Parent property')}</FieldLabel>
      {mayNest && !!parentField && (
        <FieldLabel label="Show in this view">
          <select
            aria-label="Sub-item display"
            value={display}
            onChange={(e) => show(e.target.value as View['hierarchy'])}
          >
            <option value="flat">All rows in their existing order</option>
            <option value="nested">Nest sub-items below each parent</option>
            <option value="parents">Top-level items only</option>
          </select>
        </FieldLabel>
      )}
      <FieldLabel label="Depends on property">
        {select(depends, setDepends, 'Depends on property')}
      </FieldLabel>
      <p className="muted">
        A task can be blocked by its status or by an unfinished prerequisite. Changing links leaves dates and
        statuses alone. Choosing None keeps existing fields and values.
      </p>
      {!!error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}

export function TaskDetails({ row }: { row: Page }) {
  const { pages, byId, create, nav, update, toast } = useApp()
  const project = byId.get(row.parent ?? '')
  if (!project?.db || row.template) return null
  const fields = projectFields(project)
  if (!fields.parent && !fields.dependency) return null
  const plan = taskPlan(pages),
    info = plan.info(row.id)
  const open = info.open.length,
    kids = info.subtasks.length
  const addChild = () =>
    fields.parent && create(rowInput(project, pages, undefined, { [fields.parent.name]: [row.id] }))
  const group = (caption: string, list: string[], editable = false) => {
    if (!list.length) return null
    return (
      <div className="plan-group">
        <b>{caption}</b>
        {list.map((id) => {
          const task = plan.index.get(id)
          if (!task) return null
          return (
            <div key={id} className="plan-item">
              <button
                onClick={(e) => nav(id, e.altKey && e.shiftKey ? 'window' : e.metaKey)}
                className={plan.done.has(id) ? 'finished' : ''}
              >
                {plan.done.has(id) ? <Check size={14} /> : <IconOf p={task} size={14} />}
                <span className="truncate">{task.title || 'Untitled'}</span>
                {info.conflicts.includes(id) && (
                  <span title="This prerequisite is due later" className="plan-clash">
                    <TriangleAlert size={14} /> Due later
                  </span>
                )}
                <ArrowUpRight size={13} />
              </button>
              {editable && fields.parent && !task.locked && !project.locked && !row.locked && (
                <Btn
                  label={'Move to top level ' + task.title}
                  icon={GitBranch}
                  size={14}
                  onClick={async () => {
                    await update(task.id, { props: { [fields.parent!.name]: [] } }, task.rev)
                    toast('Moved to the top level')
                  }}
                />
              )}
            </div>
          )
        })}
      </div>
    )
  }
  return (
    <details className="project-links">
      <summary>
        <ChevronRight size={15} />
        <GitBranch size={15} /> Task links
        {kids > 0 && (
          <span>
            {info.completed}/{kids} sub-items done
          </span>
        )}
        {info.state === 'blocked' && (
          <span className="waiting">
            {open ? 'Waiting on ' + open : info.manuallyBlocked ? 'Marked as blocked' : 'Missing link'}
          </span>
        )}
      </summary>
      {info.manuallyBlocked && (
        <p className="muted">Its current status marks this task as blocked or waiting.</p>
      )}
      {info.unavailable.length > 0 && (
        <p className="danger">An unavailable prerequisite may be in the Bin.</p>
      )}
      {group('Parent', info.parent ? [info.parent] : [])}
      {group('Sub-items', info.subtasks, true)}
      {fields.parent && !row.locked && !project.locked && (
        <Btn icon={Plus} onClick={addChild}>
          Add sub-item
        </Btn>
      )}
      {group('Waiting on', info.open)}
      {group(
        'Completed prerequisites',
        info.prereqs.filter((id) => plan.done.has(id)),
      )}
      {group(info.state === 'done' ? 'Follow-on tasks' : 'Blocks', info.blocks)}
      {!!fields.dependency && info.prereqs.length === 0 && (
        <p className="muted">Link a prerequisite in the {fields.dependency.name} property.</p>
      )}
    </details>
  )
}
