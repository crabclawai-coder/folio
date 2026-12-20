import { useEffect, useState } from 'react'
import { Check, ChevronRight, FilePlus2, Settings2, Sparkles, X } from 'lucide-react'
import { locationOf, locations, skillText, type SkillOptions, type SkillLocation } from '../core/skills'
import type { Page } from '../core/types'
import { Btn, Empty, FieldLabel, IconOf, Modal, run, useApp } from './common'
const names: Record<SkillLocation, string> = { chat: 'Chat', page: 'On a page', meeting: 'Meeting notes' }

export function SkillSettings({ id }: { id: string }) {
  const { byId, doc, overlay, flush, refresh, reload, toast } = useApp()
  const [before] = useState(() => byId.get(id))
  const [options, change] = useState<SkillOptions>(
    () => before?.skill || { description: '', enabled: true, connected: false, locations: [...locations] },
  )
  const [instructions, show] = useState(''),
    [error, fail] = useState(''),
    [pending, wait] = useState(false)
  const close = () => overlay(null)
  useEffect(() => {
    let active = true
    void run<Page>('get', { id })
      .then((p) => {
        if (active) show(skillText(p))
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [id])
  const blocked =
    pending || !before || before.locked || byId.get(id)?.rev !== before?.rev || !!byId.get(id)?.trashed
  const save = async (reset = false) => {
    if (blocked) return
    wait(true)
    try {
      await flush()
      await run('configureSkill', { id, rev: before!.rev, options: reset ? null : options })
      if (doc?.id === id) await reload()
      else await refresh()
      close()
      toast(
        reset
          ? 'Skill removed. Your page is unchanged.'
          : options.enabled
            ? 'Writing skill saved'
            : 'Writing skill disabled',
      )
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="AI skill settings"
      close={close}
      width={570}
      footer={
        <>
          {before?.skill && (
            <Btn className="danger" disabled={blocked} onClick={() => save(true)}>
              Turn back into page
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={close}>Cancel</Btn>
          <Btn
            className="primary"
            disabled={blocked || !options.locations.length || (options.enabled && !instructions)}
            onClick={() => save()}
          >
            {before?.skill ? 'Save changes' : 'Save skill'}
          </Btn>
        </>
      }
    >
      <div className="skill-name">
        <Sparkles size={19} />
        <strong>{before?.title || 'Untitled'}</strong>
      </div>
      <p>
        The text of this page becomes a reusable writing prompt. Glimmer uses it only when selected. Edit the
        page to change the instructions.
      </p>
      {instructions && (
        <details className="skill-instructions">
          <summary>Review instructions</summary>
          <pre>{instructions}</pre>
        </details>
      )}
      <FieldLabel label="When to use this skill">
        <input
          value={options.description}
          placeholder="For example, after an interview"
          maxLength={300}
          onChange={(e) => change({ ...options, description: e.target.value })}
        />
      </FieldLabel>
      <div className="skill-places">
        {locations.map((place) => (
          <label className="field-check" key={place}>
            <input
              type="checkbox"
              checked={options.locations.includes(place)}
              onChange={(e) =>
                change({
                  ...options,
                  locations: e.target.checked
                    ? [...options.locations, place]
                    : options.locations.filter((k) => k !== place),
                })
              }
            />
            {names[place]}
          </label>
        ))}
      </div>
      <hr />
      <label className="field-check">
        <input
          type="checkbox"
          checked={options.enabled}
          onChange={(e) => change({ ...options, enabled: e.target.checked })}
        />
        Enable writing skill
      </label>
      <label className="field-check">
        <input
          type="checkbox"
          checked={options.connected}
          onChange={(e) => change({ ...options, connected: e.target.checked })}
        />
        List for Codex and other Folio MCP clients
      </label>
      <p className="muted">
        This controls the skill list. The page remains accessible through ordinary page search and links.
      </p>
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
      {before?.locked && <p className="danger">Unlock the page to change its settings.</p>}
      {!pending && !before?.locked && blocked && (
        <p className="danger">The page changed. Reopen its settings.</p>
      )}
    </Modal>
  )
}

export function SkillPicker({ all = false }: { all?: boolean }) {
  const { pages, doc, overlay, nav, setPanel, pickSkill, create, byId, flush } = useApp()
  const [q, set] = useState('')
  const [selected, choose] = useState<Page | null>(null),
    [error, fail] = useState('')
  const where = locationOf(doc)
  const entries = pages.filter(
    (p) =>
      p.skill &&
      (all || (p.skill.enabled && p.skill.locations.includes(where))) &&
      (p.title + ' ' + p.skill.description).toLowerCase().includes(q.toLowerCase().trim()),
  )
  const close = () => overlay(null)
  const preview = async (id: string) => {
    fail('')
    try {
      await flush()
      const p = await run<Page>('get', { id })
      skillText(p)
      choose(p)
    } catch (e) {
      fail((e as Error).message)
    }
  }
  const changed = selected && byId.get(selected.id)?.rev !== selected.rev
  const start = () => {
    if (!selected || changed || !selected.skill?.enabled) return
    pickSkill({ id: selected.id, rev: selected.rev })
    setPanel('ai')
    close()
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('[aria-label="Ask Glimmer"]')?.focus(),
    )
  }
  const edit = (id: string) => overlay({ type: 'skillSettings', id })
  const createBrief = async () => {
    await flush()
    await create({ icon: '✨' })
    close()
  }
  return (
    <Modal
      title={all ? 'Writing skills' : 'Choose a writing skill'}
      close={close}
      width={580}
      footer={
        <>
          {selected ? (
            <Btn onClick={() => choose(null)}>Back</Btn>
          ) : (
            <Btn icon={FilePlus2} onClick={createBrief}>
              New prompt page
            </Btn>
          )}
          <span className="spacer" />
          {selected ? (
            <>
              <Btn onClick={() => edit(selected.id)}>Settings</Btn>
              {!all && (
                <Btn className="primary" disabled={!!changed || !selected.skill?.enabled} onClick={start}>
                  Use this skill
                </Btn>
              )}
            </>
          ) : !all ? (
            <Btn onClick={() => overlay({ type: 'allSkills' })}>Manage skills</Btn>
          ) : (
            <Btn onClick={close}>Done</Btn>
          )}
        </>
      }
    >
      {selected ? (
        <>
          <h3>{selected.title}</h3>
          <pre className="skill-view">{skillText(selected)}</pre>
          {changed ? (
            <p className="danger">These instructions changed. Go back to read the new version.</p>
          ) : (
            <p>
              {all
                ? 'Edit the original page to change the instructions.'
                : 'You can add a request or choose sources before sending this brief to Glimmer.'}
            </p>
          )}
          <Btn
            icon={ChevronRight}
            onClick={() => {
              close()
              void nav(selected.id)
            }}
          >
            Open prompt page
          </Btn>
        </>
      ) : (
        <>
          <input
            type="search"
            autoFocus
            aria-label="Find a writing skill"
            placeholder="Find a writing skill"
            value={q}
            onChange={(e) => set(e.target.value)}
          />
          {!all && <p className="muted">Available here · {names[where]}</p>}
          {entries.map((p) => (
            <div key={p.id} className="skill-row">
              <button className="grow" onClick={() => preview(p.id)}>
                <IconOf p={p} />
                <span className="truncate">
                  {p.title || 'Untitled'}
                  <small>
                    {p.skill?.description || 'Writing skill'}
                    {p.skill?.enabled ? '' : ' · Disabled'}
                  </small>
                </span>
              </button>
              <Btn label={'Settings for ' + p.title} icon={Settings2} onClick={() => edit(p.id)} />
            </div>
          ))}
          {!entries.length && (
            <Empty icon={Sparkles} title="No matching skills">
              {q
                ? 'Try a different search.'
                : 'Write instructions on an ordinary page. Open Page options and choose Use as AI skill.'}
            </Empty>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </Modal>
  )
}
export function SkillChoice({ busy }: { busy: boolean }) {
  const { skill, pickSkill, byId, act } = useApp()
  const p = skill ? byId.get(skill.id) : undefined
  return (
    <div className="skill-choice">
      <Btn icon={skill ? Check : Sparkles} size={14} disabled={busy} onClick={() => act('skills')}>
        <span className="truncate">{skill ? p?.title || 'Missing skill' : 'Choose a skill'}</span>
      </Btn>
      {skill && (
        <Btn
          icon={X}
          size={14}
          label="Remove selected skill"
          disabled={busy}
          onClick={() => pickSkill(undefined)}
        />
      )}
      {skill && (skill.rev !== p?.rev || p?.trashed) && <small className="danger">Review again</small>}
    </div>
  )
}
