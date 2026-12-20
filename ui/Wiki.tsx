import { useMemo, useState } from 'react'
import {
  BadgeCheck,
  BookOpen,
  CircleDashed,
  CircleAlert,
  History,
  Plus,
  Search,
  UserRound,
} from 'lucide-react'
import { addDays, today, type Page, type Summary } from '../core/types'
import {
  enclosingWiki,
  reviewDue,
  reviewLabels,
  reviewOwner,
  reviewState,
  reviewStates,
  wikiMembers,
  type ReviewChange,
  type ReviewState,
} from '../core/wiki'
import { Btn, Empty, FieldLabel, IconOf, Modal, ago, run, useApp } from './common'

const localDay = (s: string) =>
  new Date(s.length === 10 ? s + 'T12:00' : s).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
function details(p: Summary | Page) {
  const state = reviewState(p)
  const info = p.review
  if (!info?.checked) return 'Unverified'
  if (info.changed) return 'Edited on ' + localDay(info.changed)
  if (info.through)
    return (state === 'verified' ? 'Verified through ' : 'Expired after ') + localDay(info.through)
  return 'Verified indefinitely'
}
const symbols = { verified: BadgeCheck, expired: CircleAlert, changed: History, unverified: CircleDashed }

export function ReviewStatus({ p, short = false }: { p: Summary | Page; short?: boolean }) {
  const { act } = useApp()
  const status = reviewState(p)
  return (
    <Btn
      icon={symbols[status]}
      className={'wiki-status ' + status}
      size={15}
      title={details(p)}
      onClick={() => act('review', p.id)}
    >
      {short
        ? reviewLabels[status]
        : status === 'verified' && p.review?.through
          ? details(p)
          : reviewLabels[status]}
    </Btn>
  )
}
export function ReviewDialog({ id }: { id: string }) {
  const { index, byId, doc, flush, refresh, reload, overlay, toast } = useApp()
  const [initial] = useState(() => byId.get(id))
  const [owner, setOwner] = useState(initial?.review?.owner || '')
  const [mode, choose] = useState(initial?.review?.through ? 'date' : 'always')
  const [through, setDate] = useState(initial?.review?.through || addDays(today(), 30))
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const close = () => overlay(null)
  if (!initial)
    return (
      <Modal title="Page verification" close={close}>
        Page unavailable.
      </Modal>
    )
  const changed = byId.get(id)?.rev !== initial.rev || !!byId.get(id)?.trashed
  const blocked = busy || initial.locked || changed
  const me = index.prefs.user || 'Me'
  const r = initial.review
  const submit = async (change: ReviewChange) => {
    if (blocked) return
    wait(true)
    fail('')
    try {
      await flush()
      const saved = await run<Page>('reviewPage', {
        id,
        rev: initial.rev,
        change: { ...change, owner: owner.trim().toLowerCase() === me.toLowerCase() ? '' : owner.trim() },
      })
      if (doc?.id === id) await reload()
      else await refresh()
      close()
      toast(
        change.action === 'verify'
          ? details(saved)
          : change.action === 'remove'
            ? 'Verification removed'
            : change.wiki === false
              ? 'Wiki removed. All pages kept.'
              : change.wiki
                ? 'Wiki created'
                : 'Owner saved',
      )
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const status = reviewState(initial),
    Mark = symbols[status]
  return (
    <Modal
      title="Page verification"
      close={close}
      width={520}
      className="review-dialog"
      footer={
        <>
          {r?.checked && (
            <Btn className="danger" disabled={blocked} onClick={() => submit({ action: 'remove' })}>
              Remove verification
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={close}>Cancel</Btn>
          <Btn
            disabled={blocked || (mode === 'date' && (!through || through < today()))}
            className="primary"
            icon={BadgeCheck}
            onClick={() => submit({ action: 'verify', through: mode === 'always' ? undefined : through })}
          >
            {r?.checked ? 'Verify again' : 'Verify page'}
          </Btn>
        </>
      }
    >
      <div className={'review-head ' + status}>
        <Mark size={25} />
        <div>
          <strong>{initial.title || 'Untitled'}</strong>
          <small>
            {details(initial)}
            {r?.checked ? ' · Last checked ' + localDay(r.checked) : ''}
          </small>
        </div>
      </div>
      {initial.locked && <p>Unlock this page before changing its verification.</p>}
      {changed && (
        <p className="danger" role="alert">
          This page has changed. Open it again to review the latest copy.
        </p>
      )}
      {error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
      <div className="review-fields">
        <FieldLabel label="Page owner">
          <input
            placeholder={me}
            value={owner}
            maxLength={120}
            disabled={blocked}
            onChange={(e) => setOwner(e.target.value)}
          />
        </FieldLabel>
        <Btn disabled={blocked || owner === (r?.owner || '')} onClick={() => submit({ owner })}>
          Save owner
        </Btn>
      </div>
      <small>Leave blank to use your own name. This field is a local label and sends no notifications.</small>
      <div className="review-fields">
        <FieldLabel label="Keep verified">
          <select
            value={mode}
            disabled={blocked}
            onChange={(e) => {
              choose(e.target.value)
              if (e.target.value !== 'always' && e.target.value !== 'date')
                setDate(addDays(today(), Number(e.target.value)))
            }}
          >
            <option value="always">Indefinitely</option>
            <option value="7">One week</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
            <option value="365">One year</option>
            <option value="date">Through a date</option>
          </select>
        </FieldLabel>
        {mode !== 'always' && (
          <FieldLabel label="Last verified day">
            <input
              type="date"
              min={today()}
              value={through}
              disabled={blocked}
              onChange={(e) => {
                choose('date')
                setDate(e.target.value)
              }}
            />
          </FieldLabel>
        )}
      </div>
      <p>Changes to the content or an expired date will flag this page in Inbox.</p>
      <hr />
      <div className="row-actions">
        {initial.kind === 'page' && (
          <Btn icon={BookOpen} disabled={blocked} onClick={() => submit({ wiki: !r?.wiki })}>
            {r?.wiki ? 'Undo wiki' : 'Turn into wiki'}
          </Btn>
        )}
        <Btn onClick={() => overlay({ type: 'wikiDirectory' })}>Manage reviews</Btn>
      </div>
    </Modal>
  )
}
export type WikiTab = 'home' | 'all' | 'mine' | 'due'
const tabs: Record<WikiTab, string> = {
  home: 'Home',
  all: 'All pages',
  mine: 'Pages I own',
  due: 'Needs review',
}
export function WikiHeader({ p, tab, select }: { p: Page; tab: WikiTab; select: (tab: WikiTab) => void }) {
  const { byId, nav, index, create } = useApp()
  const root = enclosingWiki(p, byId)
  if (!p.review && !root) return null
  return (
    <section className="wiki-head">
      <div className="wiki-meta">
        {root && (
          <Btn icon={BookOpen} size={14} onClick={() => nav(root.id)} title="Open wiki">
            <span className="truncate">{root.title || 'Untitled'}</span>
          </Btn>
        )}
        {p.review?.wiki && (
          <span>
            <BookOpen size={15} />
            Wiki
          </span>
        )}
        <ReviewStatus p={p} />
        <span>
          <UserRound size={14} />
          <span className="truncate">{reviewOwner(p, index.prefs.user)}</span>
        </span>
      </div>
      {p.review?.wiki && (
        <div className="wiki-tabs" role="tablist" aria-label="Wiki views">
          {(Object.keys(tabs) as WikiTab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => select(t)}>
              {tabs[t]}
            </button>
          ))}
          <span className="spacer" />
          {!p.locked && (
            <Btn icon={Plus} size={14} onClick={() => create({ parent: p.id })}>
              New page
            </Btn>
          )}
        </div>
      )}
    </section>
  )
}

export function ReviewTable({ root, tab }: { root?: string; tab: WikiTab }) {
  const { index, pages, byId, nav, overlay } = useApp()
  const [query, setQuery] = useState(''),
    [owner, setOwner] = useState(''),
    [status, setStatus] = useState<ReviewState | 'wiki' | ''>(''),
    [order, sort] = useState('tree')
  const [limit, show] = useState(60)
  const me = index.prefs.user || 'Me'
  const source = useMemo(
    () => (root ? wikiMembers(root, pages) : pages.filter((p) => p.review)),
    [pages, root],
  )
  const owners = Array.from(new Set(source.map((p) => reviewOwner(p, me)))).sort()
  const term = query.toLowerCase().trim()
  const rows = source.filter((p) => {
    const name = reviewOwner(p, me)
    return (
      (tab !== 'mine' || name === me) &&
      (tab !== 'due' || reviewDue(p)) &&
      (!term || (p.title + ' ' + name).toLowerCase().includes(term)) &&
      (tab === 'mine' || !owner || name === owner) &&
      (!status || (status === 'wiki' ? p.review?.wiki : reviewState(p) === status))
    )
  })
  if (order === 'title') rows.sort((a, b) => a.title.localeCompare(b.title, 'en-GB', { numeric: true }))
  if (order === 'recent') rows.sort((a, b) => b.updated.localeCompare(a.updated))
  if (order === 'expiry')
    rows.sort((a, b) => (a.review?.through || 'z').localeCompare(b.review?.through || 'z'))
  return (
    <section className="review-table" aria-label="Page reviews">
      <div className="wiki-tools">
        <label>
          <Search size={15} />
          <input
            type="search"
            value={query}
            placeholder="Search pages or owners"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {tab !== 'mine' && (
          <select aria-label="Filter by owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">All owners</option>
            {owners.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        )}
        <select
          aria-label="Filter by verification"
          value={status}
          onChange={(e) => setStatus(e.target.value as typeof status)}
        >
          <option value="">All statuses</option>
          <option value="wiki">Wiki homes</option>
          {reviewStates.map((s) => (
            <option value={s} key={s}>
              {reviewLabels[s]}
            </option>
          ))}
        </select>
        <select aria-label="Sort by" value={order} onChange={(e) => sort(e.target.value)}>
          <option value="tree">Page order</option>
          <option value="title">Title A–Z</option>
          <option value="recent">Last edited</option>
          <option value="expiry">Earliest expiry</option>
        </select>
      </div>
      {rows.length ? (
        <>
          <div className="review-list">
            <div className="review-line header">
              <span>Page · {rows.length}</span>
              <span>Owner</span>
              <span>Verification</span>
            </div>
            {rows.slice(0, limit).map((p) => (
              <div className="review-line" key={p.id}>
                <button
                  className="review-target"
                  onClick={(e) => {
                    overlay(null)
                    void nav(p.id, e.altKey && e.shiftKey ? 'window' : e.metaKey)
                  }}
                >
                  {p.review?.wiki ? <BookOpen size={17} /> : <IconOf p={p} />}
                  <span className="truncate">
                    {p.title || 'Untitled'}
                    <small className="truncate">
                      {p.parent && p.parent !== root ? (byId.get(p.parent)?.title || 'Untitled') + ' · ' : ''}
                      {ago(p.updated)}
                    </small>
                  </span>
                </button>
                <span className="truncate">{reviewOwner(p, me)}</span>
                <div>
                  <ReviewStatus p={p} short />
                  <small>{p.review?.through ? 'Through ' + localDay(p.review.through) : ''}</small>
                </div>
              </div>
            ))}
          </div>
          {rows.length > limit && <Btn onClick={() => show(limit + 60)}>Show more pages</Btn>}
        </>
      ) : (
        <Empty icon={BookOpen} title={tab === 'due' ? 'No reviews due' : 'No matching pages'}>
          {source.length
            ? 'Try another owner or status.'
            : root
              ? 'Add a page inside this wiki to see it here.'
              : 'Open Page options on a page to set an owner, verify it or make a wiki.'}
        </Empty>
      )}
    </section>
  )
}
export function WikiDirectory() {
  const { overlay } = useApp()
  return (
    <Modal title="Wikis and page reviews" width={760} close={() => overlay(null)}>
      <ReviewTable tab="all" />
    </Modal>
  )
}
