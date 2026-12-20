/** A private, human-readable export. The folder can be read from disk without running a service. */
import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import {
  closeSync,
  constants,
  copyFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { blocksText } from './blocks'
import { calculator } from './compute'
import { esc, exportHtml, type LibraryScope } from './offline'
import type { Workspace } from './store'
import { mediaType } from './transfer'
import { now, stringValue, type Summary } from './types'

const frontCss = `:root{--ink:#202823;--muted:#666e68;--paper:#fff;--tint:#eef5f2;--line:#e3eae5;--accent:#166855;color-scheme:light dark}
*{box-sizing:border-box}body{margin:0 auto;background:var(--paper);color:var(--ink);font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;max-width:1100px;padding:4em 26px 9em}
header{max-width:770px}small,strong{font-weight:580;letter-spacing:.025em;color:var(--accent)}small{font-size:12px;text-transform:uppercase}
h1{font-size:clamp(32px,6vw,54px);letter-spacing:-.055em;line-height:1.1;margin:14px 0;overflow-wrap:anywhere}p{color:var(--muted)}a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
nav{display:flex;align-items:center;gap:10px;position:sticky;top:0;padding:1rem 0;background:var(--paper)}
input,select{border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);padding:11px 14px;font:inherit;outline-color:var(--accent);min-width:0}input{flex:1}select{max-width:35%}
#label{margin:0 0 10px;font-size:14px;color:var(--muted)}
ol{list-style:none;padding:0;margin:0}
li{border-top:1px solid var(--line);padding:13px 10px}
li:hover{background:var(--tint)}
a{display:block;font-weight:600;color:var(--ink);overflow-wrap:anywhere;font-size:17px}
em{display:block;font-size:13px;color:var(--muted);font-style:normal;overflow-wrap:anywhere}
aside{background:var(--tint);padding:12px 18px;border-radius:8px;color:var(--accent);margin-top:25px}
mark{background:#f7df9a;color:#332907;border-radius:3px}
@media(prefers-color-scheme:dark){:root{--ink:#efefed;--muted:#a8afa9;--paper:#1d201f;--line:#363a38;--tint:#283733;--accent:#96d6bc}}
@media (max-width:570px){body{padding:2em 16px}nav{align-items:stretch;flex-wrap:wrap}input{flex-basis:100%}select{max-width:48%;width:48%}}`

// Constant, hash-pinned script. Workspace content is escaped into text nodes.
// Files do not use a localhost server, cookies, remote JavaScript or browser storage.
const searchScript = `'use strict';
const field=document.querySelector('input');
const group=document.querySelector('#scope'),kind=document.querySelector('#kind');
const results=Array.from(document.querySelectorAll('li')).map(el=>({el,title:el.querySelector('a').textContent.toLocaleLowerCase(),body:el.querySelector('template').content.textContent,caption:el.querySelector('em').textContent}));
function apply(){
 const tokens=field.value.trim().toLocaleLowerCase().split(/\\s+/).filter(Boolean);
 let seen=0;
 for(const {el,title,body,caption} of results){
  const haystack=body.toLocaleLowerCase();
  const ok=(!kind.value||el.dataset.kind.split(" ").includes(kind.value))&&(!group.value||el.dataset.group===group.value)&&tokens.every(s=>title.includes(s)||haystack.includes(s));
  el.hidden=!ok;
  if(!ok)continue;
  seen++;
  const snippet=el.querySelector('em');
  const key=tokens.find(word=>haystack.includes(word));
  if(!key){snippet.textContent=caption;continue}
  const offset=haystack.indexOf(key),finish=offset+key.length,start=Math.max(0,offset-72);
  const hit=document.createElement('mark');
  hit.textContent=body.slice(offset,finish);
  snippet.replaceChildren((start?'…':'')+body.slice(start,offset),hit,body.slice(finish,finish+105)+(body.length>finish+105?'…':''));
 }
 document.querySelector('#label').textContent=seen===0?'No matching pages':seen+(seen===1?' page':' pages');
}
field.addEventListener('input',apply);
group.addEventListener('change',apply);
kind.addEventListener('change',apply);
window.addEventListener('pageshow',apply);
document.addEventListener('keydown',e=>{
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();field.focus();field.select()}
 if(e.key==='Escape'){field.value='';group.value='';kind.value='';apply()}
});
apply();`
function front(
  title: string,
  roots: Summary[],
  content: string,
  count: number,
  files: number,
  generated: string,
) {
  const digest = createHash('sha256').update(searchScript).digest('base64')
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-" +
    digest +
    "'; form-action 'none'; base-uri 'none'"
  const options = roots
    .map((p) => '<option value="' + esc(p.id) + '">' + esc(p.title || 'Untitled') + '</option>')
    .join('')
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${policy}"><title>${esc(title)} · Folio library</title>
 <style>${frontCss}</style></head><body>
 <header><small>Folio · Offline library</small><h1>${esc(title)}</h1>
 <p>${count.toLocaleString('en-GB')} pages and records · ${files} attached files · ${esc(new Date(generated).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }))}</p></header>
 <nav><input type="search" placeholder="Search titles, contents and properties" aria-label="Search library" autocomplete="off" spellcheck="false">
 <select id="scope" aria-label="Section"><option value="">All sections</option>${options}</select>
 <select id="kind" aria-label="Type"><option value="">All types</option><option value="page">Pages</option><option value="database">Databases</option><option value="row">Rows</option><option value="folder">File folders</option><option value="meeting">Meetings</option><option value="event">Events</option></select></nav>
 <div role="status" id="label">${count} pages</div><ol>${content}</ol>
 <aside>This private, read-only copy includes attachments and database fields. Keep the folder together. Open Folio for editing, comments and history.</aside>
 <script>${searchScript}</script></body></html>`
}
function checksum(path: string) {
  const fd = openSync(path, 'r'),
    buffer = Buffer.allocUnsafe(1024 * 1024),
    sha = createHash('sha256')
  try {
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null)
      if (!n) break
      sha.update(buffer.subarray(0, n))
    }
    return sha.digest('hex')
  } finally {
    closeSync(fd)
  }
}
const allowed = new Map(
  Object.entries({
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/avif': '.avif',
    'audio/mpeg': '.mp3',
    'audio/wav': '.wav',
    'audio/mp4': '.m4a',
    'audio/ogg': '.ogg',
    'audio/flac': '.flac',
    'video/webm': '.webm',
    'video/mp4': '.mp4',
    'video/quicktime': '.mov',
    'application/pdf': '.pdf',
  }),
)
export function exportLibrary(
  db: Workspace,
  destination: string,
  root?: string,
  art?: (name: string) => string | undefined,
) {
  const generated = now(),
    dir = mkdtempSync(join(destination, 'Folio Library ' + generated.slice(0, 10) + ' - '))
  try {
    mkdirSync(join(dir, 'Files'), { mode: 0o700 })
    mkdirSync(join(dir, 'Pages'), { mode: 0o700 })
    const put = (name: string, body: string) =>
      writeFileSync(join(dir, name), body, { flag: 'wx', mode: 0o600 })
    return db.readSnapshot(() => {
      const visible = db.list().filter((p) => !p.trashed && !p.template)
      const children = new Map<string, Summary[]>()
      for (const p of visible) {
        const key = p.parent || ''
        if (!children.has(key)) children.set(key, [])
        children.get(key)!.push(p)
      }
      const target = root && db.get(root)
      const roots = target ? visible.filter((p) => p.id === target.id) : children.get('') || []
      if (!roots.length) throw Error('Choose a page or workspace with active content.')
      const pages = new Map<string, Summary>(),
        section = new Map<string, string>()
      function collect(p: Summary, top: string) {
        if (pages.has(p.id)) throw Error('Repeated page in export tree')
        if (!/^[a-zA-Z0-9_-]{1,120}$/.test(p.id)) throw Error('Invalid page identifier')
        pages.set(p.id, p)
        section.set(p.id, top)
        for (const child of children.get(p.id) || []) collect(child, top)
      }
      roots.forEach((p) => collect(p, p.id))
      const get = calculator([...pages.values()])
      const records = new Map<string, ReturnType<LibraryScope['attachment']>>()
      const hashes = new Set<string>()
      let bytes = 0
      const attachment: LibraryScope['attachment'] = (id) => {
        const cached = records.get(id)
        if (cached) return cached
        const { file, path } = db.file(id)
        const type = mediaType(file.name)
        const extension = allowed.get(type)
        const filename = file.hash + (extension || '.download')
        if (!hashes.has(filename)) {
          const to = join(dir, 'Files', filename)
          copyFileSync(path, to, constants.COPYFILE_EXCL)
          chmodSync(to, 0o600)
          if (checksum(to) !== file.hash) throw Error('An attachment did not match its saved hash.')
          hashes.add(filename)
          bytes += file.size
        }
        const record = {
          name: basename(file.name),
          type: extension ? type : 'application/octet-stream',
          uri: '../Files/' + filename,
        }
        records.set(id, record)
        return record
      }
      const index: string[] = []
      const label = (p: Summary) => esc(p.title || 'Untitled')
      const link = (p: Summary) => '<a href="' + esc(p.id) + '.html">' + label(p) + '</a>'
      for (const p of pages.values()) {
        const entry = db.get(p.id)
        const ancestors: Summary[] = []
        let parent = pages.get(p.parent || '')
        while (parent) {
          ancestors.unshift(parent)
          parent = pages.get(parent.parent || '')
        }
        const nested = (children.get(p.id) || []).filter((x) => !p.db || x.kind !== 'row')
        const top =
          '<nav style="max-width:1240px;padding:15px 24px;margin:auto;overflow-wrap:anywhere;font-size:14px"><a href="../index.html">Folio library</a>' +
          ancestors.map((a) => '&nbsp; / &nbsp;' + link(a)).join('') +
          '</nav>'
        const childrenLinks = nested.length
          ? '<hr><h2>Inside this page</h2>' + nested.map((child) => '<p>' + link(child) + '</p>').join('')
          : ''
        const extra =
          entry.links?.flatMap((l) => (pages.get(l.id) ? ['<p>' + link(pages.get(l.id)!) + '</p>'] : [])) ??
          []
        const bottom = childrenLinks + (extra.length ? '<h2>Related</h2>' + extra.join('') : '')
        put(
          'Pages/' + p.id + '.html',
          exportHtml(db, entry, art, { pages, children, get, attachment, top, bottom }),
        )
        const props = Object.values(entry.props).map(stringValue)
        const contents = [...props, blocksText(entry.blocks)].join(' ').replace(/\s+/g, ' ').trim()
        const trail = ancestors.map(label).join(' / ')
        index.push(
          `<li data-group="${esc(section.get(p.id))}" data-kind="${esc(p.kind)}${p.folder ? ' folder' : p.meeting ? ' meeting' : ''}"><a href="Pages/${p.id}.html">${label(p)}</a><em>${trail || 'Top level'} · ${p.folder ? 'File folder' : p.meeting ? 'Meeting note' : p.kind === 'row' ? 'Database row' : esc(p.kind[0].toUpperCase() + p.kind.slice(1))}</em><template>${esc(contents)}</template></li>`,
        )
      }
      const title = target ? target.title || 'Untitled' : db.prefs().name || 'My workspace'
      put('index.html', front(title, roots, index.join(''), pages.size, records.size, generated))
      return {
        directory: dir,
        index: join(dir, 'index.html'),
        pages: pages.size,
        files: records.size,
        copied: hashes.size,
        bytes,
        generated,
      }
    })
  } catch (error) {
    // This directory was created exclusively for the export above.
    rmSync(dir, { recursive: true, force: true })
    throw error
  }
}
