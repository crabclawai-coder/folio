import { useEffect, useRef, useState } from 'react'
import { Image as Photo, Move, Search, Upload, Check, RotateCcw } from 'lucide-react'
import { tints, isTint, coverPosition, pageArt, symbolUri, centre, type Tint, type Focus } from '../core/art'
import type { Page } from '../core/types'
import { Btn, Modal, coverUrl, run, upload, useApp, type Overlay } from './common'

type Choice = 'symbol' | 'emoji' | 'cover' | 'files'
type ImageFile = { type: string; url: string; name: string }
const categories: Record<Choice, string> = {
  symbol: 'Icons',
  emoji: 'Emoji',
  cover: 'Gallery',
  files: 'Workspace images',
}
export function ArtPicker({ m }: { m: Overlay }) {
  const { overlay, update, byId } = useApp()
  const page = byId.get(m.id!)
  const icon = m.type === 'icon'
  const initial = page?.icon?.split(':') || []
  const [tint, colour] = useState<Tint>(initial[0] === 'symbol' && isTint(initial[2]) ? initial[2] : 'grey')
  const [mode, pick] = useState<Choice>(icon ? (initial[0] === 'symbol' ? 'symbol' : 'emoji') : 'cover')
  const [q, query] = useState(''),
    [count, limit] = useState(120),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const [files, setFiles] = useState<ImageFile[]>([])
  const source = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null)
  const reset = (value = '') => {
    query(value)
    limit(120)
    fail('')
    list.current?.scrollTo(0, 0)
  }
  useEffect(() => {
    if (mode !== 'files') return
    let active = true
    void run<ImageFile[]>('attachments')
      .then((entries) => {
        if (active) setFiles(entries.filter((f) => /^image\/(png|jpeg|gif|webp|avif)$/i.test(f.type)))
      })
      .catch((e) => fail(e.message))
    return () => {
      active = false
    }
  }, [mode])
  const data =
    mode === 'files'
      ? files
          .filter((f) => f.name.toLowerCase().includes(q.trim().toLowerCase()))
          .map((f) => ({ label: f.name, value: f.url }))
      : pageArt(mode, q, tint)
  const close = () => overlay(null)
  const choose = async (value: string | File) => {
    if (!page || busy) return
    wait(true)
    try {
      if (typeof value !== 'string' && !/^image\/(png|jpeg|gif|webp|avif)$/i.test(value.type))
        throw Error('Choose a PNG, JPEG, WebP, AVIF or GIF image.')
      const v = typeof value === 'string' ? value : await upload(value)
      await update(page.id, icon ? { icon: v } : { cover: v }, page.rev)
      close()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const raw =
    icon &&
    mode === 'emoji' &&
    /^\p{Extended_Pictographic}/u.test(q) &&
    Array.from(new Intl.Segmenter().segment(q)).length === 1
  const kinds: Choice[] = icon ? ['emoji', 'symbol', 'files'] : ['cover', 'files']
  return (
    <Modal
      title={icon ? 'Page icon' : 'Page cover'}
      close={close}
      width={550}
      className="art-modal"
      footer={
        <>
          <Btn disabled={busy} icon={Upload} onClick={() => source.current?.click()}>
            Upload image
          </Btn>
          <input
            ref={source}
            type="file"
            hidden
            accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void choose(f)
              e.target.value = ''
            }}
          />
          <span className="spacer" />
          <Btn disabled={busy} className="danger" onClick={() => choose('')}>
            Remove
          </Btn>
        </>
      }
    >
      <div role="tablist" aria-label="Picture type" className="wiki-tabs">
        {kinds.map((k) => (
          <button
            role="tab"
            aria-selected={k === mode}
            key={k}
            onClick={() => {
              pick(k)
              reset()
            }}
          >
            {categories[k]}
          </button>
        ))}
      </div>
      <div className="art-search">
        <Search size={16} />
        <input
          autoFocus
          type="search"
          aria-label="Find artwork"
          value={q}
          onChange={(e) => reset(e.target.value)}
          placeholder={
            mode === 'symbol'
              ? 'Search icons'
              : mode === 'emoji'
                ? 'Search or paste an emoji'
                : mode === 'cover'
                  ? 'Search covers'
                  : 'Search by filename'
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && q.trim() && (data.length || raw)) {
              e.preventDefault()
              void choose(raw ? q : data[0].value)
            }
          }}
        />
        {raw && <Btn onClick={() => choose(q)}>Use {q}</Btn>}
      </div>
      {mode === 'symbol' && (
        <div className="symbol-tints">
          {Object.entries(tints).map(([k, c]) => (
            <button
              key={k}
              title={k}
              aria-label={'Colour ' + k}
              aria-pressed={k === tint}
              onClick={() => colour(k as Tint)}
              style={{ backgroundColor: c }}
            >
              {k === tint && <Check size={15} />}
            </button>
          ))}
        </div>
      )}
      {error && <p className="danger">{error}</p>}
      <div className="art-scroll" ref={list}>
        <div className={'art-choices ' + mode}>
          {data.slice(0, count).map(({ label, value }) => (
            <button
              key={value}
              disabled={busy}
              aria-label={label}
              title={label}
              onClick={() => choose(value)}
              className={value === (icon ? page?.icon : page?.cover) ? 'current' : ''}
            >
              {mode === 'emoji' ? (
                value
              ) : (
                <img loading="lazy" src={mode === 'symbol' ? symbolUri(value) : coverUrl(value)} alt="" />
              )}
              {(mode === 'cover' || mode === 'files') && <span className="truncate">{label}</span>}
            </button>
          ))}
        </div>
        {!data.length && (
          <div className="no-art">
            <Photo size={24} />
            {raw
              ? 'Choose Use above to add the pasted emoji.'
              : mode === 'files'
                ? 'No matching images. Choose Upload image to add one.'
                : 'No matches. Try a shorter name.'}
          </div>
        )}
        {count < data.length && (
          <Btn onClick={() => limit(count + 160)}>Show more · {data.length - count} left</Btn>
        )}
      </div>
    </Modal>
  )
}

export function PageCover({ p }: { p: Page }) {
  const { act, update, toast } = useApp()
  const [adjust, setAdjust] = useState(false),
    [position, move] = useState<Focus>(p.coverFocus || centre)
  const start = useRef<{ x: number; y: number; w: number; h: number; pos: Focus } | undefined>(undefined)
  const frame = useRef<HTMLDivElement>(null)
  const aspect = useRef(1000 / 320)
  const url = coverUrl(p.cover)
  useEffect(() => {
    const img = new Image()
    img.onload = () => {
      if (img.naturalHeight) aspect.current = img.naturalWidth / img.naturalHeight
    }
    img.src = url
    return () => {
      img.onload = null
    }
  }, [url])
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)))
  const save = async () => {
    try {
      await update(p.id, { coverFocus: position }, p.rev)
      setAdjust(false)
    } catch (e) {
      toast((e as Error).message)
    }
  }
  return (
    <div
      ref={frame}
      className={'page-cover' + (adjust ? ' adjusting' : '')}
      tabIndex={adjust ? 0 : -1}
      aria-label="Page cover"
      style={{
        backgroundImage: 'url("' + url + '")',
        backgroundPosition: coverPosition(adjust ? position : p.coverFocus),
      }}
      onPointerDown={(e) => {
        if (!adjust || e.target !== e.currentTarget || e.button !== 0) return
        const { width, height } = e.currentTarget.getBoundingClientRect()
        const w = Math.max(0, height * aspect.current - width),
          h = Math.max(0, width / aspect.current - height)
        start.current = { x: e.clientX, y: e.clientY, w, h, pos: position }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const s = start.current
        if (!adjust || !s || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        move({
          x: s.w >= 1 ? clamp(s.pos.x + ((s.x - e.clientX) * 100) / s.w) : s.pos.x,
          y: s.h >= 1 ? clamp(s.pos.y + ((s.y - e.clientY) * 100) / s.h) : s.pos.y,
        })
      }}
      onLostPointerCapture={() => (start.current = undefined)}
      onKeyDown={(e) => {
        if (!adjust) return
        if (e.key === 'Escape') {
          e.stopPropagation()
          setAdjust(false)
          return
        }
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter') void save()
        if (!['ArrowUp', 'ArrowLeft', 'ArrowRight', 'ArrowDown'].includes(e.key)) return
        e.preventDefault()
        const d = e.shiftKey ? 10 : 2
        move({
          x: clamp(position.x + (e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0)),
          y: clamp(position.y + (e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0)),
        })
      }}
    >
      {!p.locked &&
        (adjust ? (
          <>
            <div className="drag-hint">Drag to reposition or use the arrow keys</div>
            <div className="position-actions">
              <Btn
                className="glass"
                icon={RotateCcw}
                size={14}
                label="Reset cover position"
                onClick={() => move(centre)}
              />
              <Btn className="glass" onClick={() => setAdjust(false)}>
                Cancel
              </Btn>
              <Btn className="glass" onClick={save}>
                Save position
              </Btn>
            </div>
          </>
        ) : (
          <>
            <Btn className="glass" onClick={() => act('cover')}>
              Change cover
            </Btn>
            <Btn
              className="glass"
              icon={Move}
              size={14}
              onClick={() => {
                move(p.coverFocus || centre)
                setAdjust(true)
                requestAnimationFrame(() => frame.current?.focus())
              }}
            >
              Reposition
            </Btn>
          </>
        ))}
    </div>
  )
}
