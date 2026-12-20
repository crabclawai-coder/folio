import { useState, useMemo } from 'react'
import { Btn, FieldLabel, Modal, useApp, run } from './common'
import { replaceText } from '../core/replace'
import type { Page } from '../core/types'
export function Replace({ page, initial, close }: { page: Page; initial: string; close: () => void }) {
  const { update, reload, toast, flush } = useApp()
  const [opts, set] = useState({ query: initial, caseSensitive: false, words: false, code: false })
  const [replacement, put] = useState('')
  const [current, move] = useState(0)
  const [busy, wait] = useState(false),
    [error, fail] = useState('')
  const patch = (o: Partial<typeof opts>) => {
    set({ ...opts, ...o })
    move(0)
    fail('')
  }
  const { matches, warning } = useMemo(() => {
    try {
      return { matches: replaceText(page.blocks, opts), warning: '' }
    } catch (e) {
      return { matches: [], warning: (e as Error).message }
    }
  }, [page.blocks, opts])
  const hit = matches[current]
  const apply = async (all: boolean) => {
    wait(true)
    try {
      await flush()
      const original = await run<Page>('get', { id: page.id })
      if (original.rev !== page.rev || original.locked)
        throw Error('This page changed. Review it before replacing.')
      const blocks = structuredClone(original.blocks)
      replaceText(blocks, opts, replacement, all ? undefined : [current])
      await update(page.id, { blocks }, original.rev)
      await reload()
      toast(all ? 'Replaced ' + matches.length + ' matches' : 'Replaced one match')
      close()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="Find and replace"
      close={close}
      footer={
        <>
          <Btn onClick={close}>Cancel</Btn>
          <Btn disabled={!hit || busy} onClick={() => apply(false)}>
            Replace this
          </Btn>
          <Btn className="primary" disabled={!hit || busy} onClick={() => apply(true)}>
            Replace all ({matches.length})
          </Btn>
        </>
      }
    >
      <FieldLabel label="Find text">
        <input value={opts.query} onChange={(e) => patch({ query: e.target.value })} autoFocus />
      </FieldLabel>
      <FieldLabel label="Replace with">
        <input
          value={replacement}
          onChange={(e) => put(e.target.value)}
          placeholder="Leave empty to delete matches"
        />
      </FieldLabel>
      <div className="row-actions">
        {(['caseSensitive', 'words', 'code'] as const).map((k, i) => (
          <label key={k}>
            <input type="checkbox" checked={opts[k]} onChange={(e) => patch({ [k]: e.target.checked })} />{' '}
            {['Match case', 'Whole words', 'Include code'][i]}
          </label>
        ))}
      </div>
      <p className="muted">
        Page text and table cells only. Links keep their destination. Titles and properties stay unchanged.
      </p>
      {hit ? (
        <div className="action-card" style={{ overflowWrap: 'anywhere' }}>
          <div className="row-actions">
            <Btn disabled={current === 0} onClick={() => move(current - 1)}>
              Previous
            </Btn>
            {current + 1} of {matches.length}
            <Btn disabled={current + 1 >= matches.length} onClick={() => move(current + 1)}>
              Next
            </Btn>
          </div>
          <p>
            {hit.before}
            <mark>{hit.match}</mark>
            {hit.after}
          </p>
          <p>
            {hit.before}
            <strong>{replacement}</strong>
            {hit.after}
          </p>
        </div>
      ) : (
        opts.query && !warning && <p>No matching text</p>
      )}
      {(warning || error) && <p className="danger">{warning || error}</p>}
    </Modal>
  )
}
