import { useEffect, useState } from 'react'
import { Btn, Modal, FieldLabel, run, useApp } from './common'
import { addDays, today, type Page, type Summary } from '../core/types'
import { suggestLoad, type readSprints, type SprintChange } from '../core/sprints'
import './local.css'
type Plan = ReturnType<typeof readSprints>
const display = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 2 })
export function Sprints({ db, close }: { db: Summary | Page; close: () => void }) {
  const { flush, refresh, nav } = useApp()
  const [plan, load] = useState<Plan>()
  const [key, select] = useState(''),
    [ids, check] = useState<string[]>([]),
    [target, to] = useState(''),
    [q, find] = useState('')
  const [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const [draft, edit] = useState<SprintChange>()
  const [owner, who] = useState(db.db?.planning?.owner || ''),
    [estimate, cost] = useState(db.db?.planning?.estimate || '')
  async function read(preferred?: string) {
    await flush()
    const data: Plan = await run('sprints', { id: db.id })
    load(data)
    check([])
    to('')
    fail('')
    select(preferred ?? data.cycles.find((c) => c.state === 'active')?.id ?? '')
  }
  useEffect(() => {
    read().catch((e) => fail(e.message))
  }, [db.id])
  const commit = async (change: SprintChange) => {
    if (!plan || busy) return
    wait(true)
    fail('')
    try {
      const res = await run('editSprint', { id: db.id, change, rev: plan.rev, serial: plan.serial })
      await refresh()
      await read(
        change.op === 'save' && !change.cycle
          ? res.planning.cycles.at(-1).id
          : change.op === 'remove'
            ? ''
            : change.op === 'assign'
              ? change.cycle || ''
              : key,
      )
      edit(undefined)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const cycle = plan?.cycles.find((c) => c.id === key),
    stats = cycle?.stats || plan?.backlog
  const locked = db.locked || busy,
    closed = cycle?.state === 'closed'
  const tasks =
    plan?.rows.filter(
      (r) =>
        (closed ? cycle.tasks.includes(r.id) : key ? r.cycle === key : !r.cycle && !r.done) &&
        [r.title, ...r.people].join(' ').toLowerCase().includes(q.toLowerCase()),
    ) || []
  const destination = plan?.cycles.find((c) => c.id === target && c.state !== 'closed')
  const selectedSet = new Set(ids)
  const selectedPoints = tasks.reduce((total, t) => total + (selectedSet.has(t.id) ? t.points : 0), 0)
  const change = (id: string) => {
    select(id)
    check([])
    to('')
    find('')
    edit(undefined)
  }
  const options = (types: string[]) =>
    db.db!.fields.filter((f) => types.includes(f.type)).map((f) => <option key={f.name}>{f.name}</option>)
  const last = plan?.cycles.at(-1)?.end || ''
  const start = last >= today() ? addDays(last, 1) : today()
  return (
    <Modal title="Sprints and workload" width={940} close={close} className="planning-dialog">
      {error && (
        <p className="danger">
          {error} <Btn onClick={() => read()}>Refresh plan</Btn>
        </p>
      )}
      {plan && stats && (
        <>
          <div className="plan-tools">
            <select aria-label="Sprint" value={key} onChange={(e) => change(e.target.value)}>
              <option value="">Open backlog</option>
              {plan.cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.state}
                </option>
              ))}
            </select>
            <Btn
              className="primary"
              disabled={locked}
              onClick={() =>
                edit({
                  op: 'save',
                  name: 'Sprint ' + (plan.cycles.length + 1),
                  start,
                  end: addDays(start, 13),
                  capacity: 0,
                })
              }
            >
              New sprint
            </Btn>
            {cycle && !closed && (
              <>
                <Btn
                  disabled={locked}
                  onClick={() =>
                    edit({
                      op: 'save',
                      cycle: key,
                      name: cycle.name,
                      start: cycle.start,
                      end: cycle.end,
                      capacity: cycle.capacity,
                    })
                  }
                >
                  Edit sprint
                </Btn>
                {cycle.state === 'planned' ? (
                  <>
                    <Btn disabled={locked} onClick={() => commit({ op: 'start', cycle: key })}>
                      Start sprint
                    </Btn>
                    {!cycle.tasks.length && (
                      <Btn disabled={locked} onClick={() => commit({ op: 'remove', cycle: key })}>
                        Remove empty sprint
                      </Btn>
                    )}
                  </>
                ) : (
                  <Btn disabled={locked} onClick={() => edit({ op: 'finish', cycle: key })}>
                    Finish sprint
                  </Btn>
                )}
              </>
            )}
          </div>
          {draft?.op === 'save' ? (
            <div className="plan-panel plan-tools">
              <FieldLabel label="Sprint name">
                <input value={draft.name} onChange={(e) => edit({ ...draft, name: e.target.value })} />
              </FieldLabel>
              <FieldLabel label="Start">
                <input
                  type="date"
                  value={draft.start}
                  onChange={(e) => edit({ ...draft, start: e.target.value })}
                />
              </FieldLabel>
              <FieldLabel label="End">
                <input
                  type="date"
                  value={draft.end}
                  onChange={(e) => edit({ ...draft, end: e.target.value })}
                />
              </FieldLabel>
              <FieldLabel label="Capacity">
                <input
                  min="0"
                  type="number"
                  value={draft.capacity}
                  onChange={(e) => edit({ ...draft, capacity: Number(e.target.value) })}
                />
              </FieldLabel>
              <Btn className="primary" disabled={locked} onClick={() => commit(draft)}>
                Save sprint
              </Btn>
              <Btn onClick={() => edit(undefined)}>Cancel</Btn>
            </div>
          ) : draft?.op === 'finish' ? (
            <div className="plan-panel">
              <p>
                Freeze this sprint’s results and move {stats.total - stats.done} open tasks. Closed results
                cannot be edited here.
              </p>
              <div className="plan-tools">
                <select
                  aria-label="Carry open tasks to"
                  value={draft.target || ''}
                  onChange={(e) => edit({ ...draft, target: e.target.value })}
                >
                  <option value="">Open backlog</option>
                  {plan.cycles
                    .filter((c) => c.state === 'planned')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
                <Btn disabled={locked} className="primary" onClick={() => commit(draft)}>
                  Confirm finish
                </Btn>
                <Btn onClick={() => edit(undefined)}>Cancel</Btn>
              </div>
            </div>
          ) : null}
          <div className="plan-panel">
            <div className="plan-tools">
              <strong>{cycle ? cycle.name : 'Open backlog'}</strong>
              <span>{cycle && cycle.start + ' – ' + cycle.end}</span>
              <span className="spacer" />
              <span>{closed ? 'At close · ' + cycle.finished : plan.estimate || 'Count tasks'}</span>
            </div>
            <div className="plan-metrics">
              <span>
                <b>
                  {stats.done} / {stats.total}
                </b>{' '}
                finished
              </span>
              <span>
                <b>
                  {display(stats.earned)} / {display(stats.points)}
                </b>{' '}
                delivered
              </span>
              <span>
                <b>{stats.blocked}</b> blocked
              </span>
              {!!cycle?.capacity && (
                <span className={stats.points > cycle.capacity ? 'danger' : ''}>
                  <b>{display(Math.abs(cycle.capacity - stats.points))}</b>
                  {stats.points > cycle.capacity ? ' over capacity' : ' remaining capacity'}
                </span>
              )}
            </div>
            <progress max={stats.points || 1} value={stats.earned} />
            {stats.people.map((p) => (
              <div className="person-load" key={p.name}>
                <span className="truncate">{p.name}</span>
                <progress max={Math.max(1, ...stats.people.map((x) => x.assigned))} value={p.remaining} />
                <span>
                  {display(p.remaining)} left of {display(p.assigned)}
                </span>
              </div>
            ))}
          </div>
          {!closed && (
            <details>
              <summary>Workload settings</summary>
              <div className="plan-tools">
                <FieldLabel label="Owner">
                  <select aria-label="Owner" value={owner} onChange={(e) => who(e.target.value)}>
                    <option value="">Unassigned</option>
                    {options(['person', 'select', 'multi_select', 'text'])}
                  </select>
                </FieldLabel>
                <FieldLabel label="Estimate">
                  <select aria-label="Estimate" value={estimate} onChange={(e) => cost(e.target.value)}>
                    <option value="">Count tasks</option>
                    {options(['number'])}
                  </select>
                </FieldLabel>
                <Btn disabled={locked} onClick={() => commit({ op: 'settings', owner, estimate })}>
                  Apply workload
                </Btn>
              </div>
              <p>
                Shared work splits evenly. Missing estimates count as zero. A capacity of zero leaves the
                sprint uncapped.
              </p>
            </details>
          )}
          <div className="plan-tools">
            <input
              placeholder="Find task or owner"
              value={q}
              onChange={(e) => {
                find(e.target.value)
                check([])
              }}
            />
            {!closed && (
              <>
                <Btn onClick={() => check(ids.length ? [] : tasks.map((t) => t.id))}>
                  {ids.length ? 'Clear selection' : 'Select visible'}
                </Btn>
                <select aria-label="Move tasks to" value={target} onChange={(e) => to(e.target.value)}>
                  <option value="">Open backlog</option>
                  {plan.cycles
                    .filter((c) => c.state !== 'closed' && c.id !== key)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
                <Btn
                  className="border"
                  disabled={locked || !ids.length || target === key}
                  onClick={() => commit({ op: 'assign', tasks: ids, cycle: target })}
                >
                  Move {ids.length} {ids.length === 1 ? 'task' : 'tasks'}
                </Btn>
              </>
            )}
          </div>
          {!key && destination && destination.capacity > 0 && (
            <div className="plan-tools">
              <Btn
                disabled={locked}
                onClick={() => {
                  const selection = suggestLoad(tasks, destination)
                  check(selection)
                  fail(
                    selection.length
                      ? ''
                      : 'No visible, unblocked tasks with positive estimates fit the remaining capacity.',
                  )
                }}
              >
                Suggest balanced selection
              </Btn>
              <span
                className={destination.stats.points + selectedPoints > destination.capacity ? 'danger' : ''}
                aria-live="polite"
              >
                {display(destination.stats.points + selectedPoints)} of {display(destination.capacity)} after
                move
              </span>
              <small className="muted">
                Favours lighter workloads. Skips blocked and zero-point tasks. Review the ticked rows before
                moving.
              </small>
            </div>
          )}
          {closed && (
            <p className="muted">
              The figures above are fixed. Rows below show the current details of surviving tasks.
            </p>
          )}
          <div className="sprint-tasks">
            {tasks.map((r) => (
              <div key={r.id}>
                {!closed && (
                  <input
                    type="checkbox"
                    aria-label={'Select ' + r.title}
                    checked={ids.includes(r.id)}
                    onChange={(e) => check(e.target.checked ? [...ids, r.id] : ids.filter((k) => k !== r.id))}
                  />
                )}
                <button
                  className="truncate left"
                  onClick={() => {
                    close()
                    nav(r.id)
                  }}
                >
                  {r.title || 'Untitled'}
                </button>
                <span className="truncate">{r.people.join(', ')}</span>
                <span>{r.done ? 'Done' : r.blocked ? 'Blocked' : 'Open'}</span>
                <b>{display(r.points)}</b>
              </div>
            ))}
          </div>
          {!tasks.length && (
            <p className="muted">
              {key ? 'Select Open backlog to move tasks into this sprint.' : 'No matching open tasks.'}
            </p>
          )}
        </>
      )}
    </Modal>
  )
}
