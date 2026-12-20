/** Produce a portable, script-free HTML page. External links only open on a deliberate click. */
import { readFileSync } from 'node:fs'
import {
  isLink,
  isLocalFile,
  pageUrl,
  formatNumber,
  cleanId,
  blockInLink,
  type Block,
  type Page,
  type Value,
  type Summary,
} from './types'
import { type Workspace } from './store'
import { calculator } from './compute'
import { symbolUri, coverPosition, isTint, tints } from './art'
import { mediaType } from './transfer'

export const esc = (s: any) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const styling = `*{box-sizing:border-box}body{--ink:#252725;--paper:#fff;--sub:#676963;--line:#e5e6e1;--card:#f4f5f2;--link:#147265;background:var(--paper);color:var(--ink);font:16px/1.62 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:0}
@media(prefers-color-scheme:dark){body{--ink:#edeeeb;--paper:#202123;--sub:#aeaead;--line:#43464a;--card:#2b2c2e;--link:#9cdacb}}
article{max-width:860px;padding:48px 38px 120px;margin:auto}article.wide{max-width:1240px}article.serif{font-family:Georgia,serif}article.mono{font-family:ui-monospace,monospace}article.small{font-size:14px}
h1,h2,h3,h4{line-height:1.23;letter-spacing:-.03em;margin:1.35em 0 .55em;overflow-wrap:anywhere}h1{font-size:2.35em;margin:.3em 0 .85em}h2{font-size:1.75em}h3{font-size:1.42em}h4{font-size:1.2em}
a{color:var(--link);text-underline-offset:3px;overflow-wrap:anywhere}p,ul,ol,figure{margin:.48em 0}p,li,blockquote,figcaption,dd{white-space:pre-wrap;overflow-wrap:anywhere}p:empty{height:.65em}
img,video,audio{max-width:100%;height:auto;display:block;border-radius:7px}audio{width:100%;height:54px}
.cover img{width:100%;height:min(26vh,290px);object-fit:cover;border-radius:0}.icon{font-size:3em;line-height:1.15}.icon img{max-width:66px;max-height:66px}
pre,.callout,.attachment{border-radius:8px;background:var(--card);padding:16px 20px;overflow-wrap:anywhere}pre{white-space:pre-wrap;tab-size:3;overflow:auto}code{font-size:.9em;background:var(--card);padding:2px 5px;border-radius:4px}pre code{padding:0}
blockquote{margin:1em 0;padding:0 1em;border-inline-start:3px solid var(--ink)}.callout{margin:14px 0}.callout>p{margin:0 0 5px}.attachment{display:inline-block;margin:6px 0;max-width:100%}figcaption{color:var(--sub);font-size:.87em}
details{margin:.7em 0}summary{cursor:pointer;font-weight:530}.columns{display:flex;gap:20px;align-items:start}.column{min-width:0;flex:1}.indent{padding-left:20px}hr{border:none;border-top:1px solid var(--line);margin:1.5em 0}
.scroll{overflow:auto}table{border-collapse:collapse;width:100%;margin:1em 0;font-size:.9em}th,td{padding:.55em .75em;max-width:430px;min-width:90px;text-align:left;vertical-align:top;border:1px solid var(--line);overflow-wrap:anywhere;white-space:pre-wrap}th{background:var(--card)}
dl{display:grid;grid-template-columns:minmax(94px,24%) 1fr;gap:8px 20px;font-size:.9em;border-bottom:1px solid var(--line);padding-bottom:1.25em}dt{color:var(--sub);overflow-wrap:anywhere}dd{margin:0;min-width:0}.done{text-decoration:line-through;color:var(--sub)}
@media(max-width:620px){article{padding:25px 18px 70px}.columns{display:block}}
@media print{article{max-width:none;padding:0}body{background:#fff;color:#111;--card:#f2f2f2;--sub:#666;--line:#ccc}figure,tr,li,h2,h3{break-inside:avoid}a{color:#165b50}.scroll{overflow:visible}th,td{min-width:0;font-size:10pt}table{table-layout:fixed}}`
export interface LibraryScope {
  pages: Map<string, Summary>
  children: Map<string, Summary[]>
  get: ReturnType<typeof calculator>
  attachment: (id: string) => { name: string; uri: string; type: string }
  top: string
  bottom: string
}
export function exportHtml(
  db: Workspace,
  page: Page,
  cover?: (name: string) => string | undefined,
  scope?: LibraryScope,
) {
  let total = 0
  const data = new Map<string, { name: string; uri: string; type: string }>()
  function asset(url: string) {
    if (!url || !isLocalFile(url)) return
    const id = new URL(url).pathname.split('/')[1]
    if (scope) return scope.attachment(id)
    if (data.has(id)) return data.get(id)!
    const { file, path } = db.file(id)
    total += file.size
    if (total > 240 * 1024 * 1024)
      throw Error('This page is too large for one HTML file. Export a workspace ZIP instead.')
    const type = mediaType(file.name)
    const mime = /^(image|audio|video)\//.test(type) ? type : 'application/octet-stream'
    const record = {
      name: file.name,
      type,
      uri: 'data:' + mime + ';base64,' + readFileSync(path).toString('base64'),
    }
    data.set(id, record)
    return record
  }
  const link = (url: string, label: string) => {
    if (!isLink(url) || url.startsWith('folio://date/')) return label
    if (scope && url.startsWith('folio://page/')) {
      const id = cleanId(url)
      if (!scope.pages.has(id)) return label
      const block = blockInLink(url)
      return '<a href="' + esc(id) + '.html' + (block ? '#' + esc(block) : '') + '">' + label + '</a>'
    }
    const item = asset(url)
    if (item) return '<a download="' + esc(item.name) + '" href="' + item.uri + '">' + label + '</a>'
    return '<a rel="noreferrer noopener" href="' + esc(url) + '">' + label + '</a>'
  }
  function inline(s: any): string {
    if (!s) return ''
    if (Array.isArray(s)) return s.map(inline).join('')
    if (typeof s === 'string') return esc(s)
    if (s.type === 'link') return link(s.href, inline(s.content))
    if (s.content) return inline(s.content)
    let value = esc(s.text)
    for (const [key, elem] of Object.entries({
      bold: 'strong',
      italic: 'em',
      strike: 'del',
      underline: 'u',
      code: 'code',
    })) {
      if (s.styles?.[key]) value = '<' + elem + '>' + value + '</' + elem + '>'
    }
    const tone = s.styles?.textColor === 'gray' ? 'grey' : s.styles?.textColor
    if (typeof tone === 'string' && isTint(tone))
      value = '<span style="color:' + tints[tone] + '">' + value + '</span>'
    return value
  }
  const ref = (id: string, title?: string) =>
    link(
      pageUrl(id),
      esc(
        (scope ? scope.pages.get(id) : db.summary(id))?.title ||
          title ||
          (scope ? 'Linked page' : 'Open in Folio'),
      ),
    )
  function blockHtml(b: Block): string {
    const body = inline(b.content),
      p = b.props || {},
      children = render(b.children || [])
    const nested = children ? '<div class="indent">' + children + '</div>' : ''
    const id = esc(b.id)
    switch (b.type) {
      case 'columnList':
        return '<div class="columns">' + children + '</div>'
      case 'tabGroup':
      case 'nestedColumns':
        return children
      case 'column':
        return (
          '<div class="column" style="flex-grow:' +
          Math.max(0.1, Number(p.width) || 1) +
          '">' +
          children +
          '</div>'
        )
      case 'heading': {
        const n = Math.min(4, Math.max(2, (Number(p.level) || 1) + 1))
        if (p.isToggleable)
          return (
            '<details open id="' +
            id +
            '"><summary><strong>' +
            body +
            '</strong></summary>' +
            nested +
            '</details>'
          )
        return '<h' + n + ' id="' + id + '">' + body + '</h' + n + '>' + nested
      }
      case 'quote':
        return '<blockquote>' + body + '</blockquote>' + nested
      case 'callout':
        return (
          '<div class="callout"><p>' + esc(p.icon || '💡') + ' &nbsp;' + body + '</p>' + children + '</div>'
        )
      case 'checkListItem':
        return (
          '<p><input type="checkbox" disabled' +
          (p.checked ? ' checked' : '') +
          '> <span class="' +
          (p.checked ? 'done' : '') +
          '">' +
          body +
          '</span></p>' +
          nested
        )
      case 'tabPanel':
      case 'toggleListItem':
        return '<details open><summary>' + body + '</summary>' + nested + '</details>'
      case 'numberedListItem':
      case 'bulletListItem':
        return '<li>' + body + children + '</li>'
      case 'codeBlock':
        return '<pre><code>' + body + '</code></pre>' + nested
      case 'divider':
        return '<hr>'
      case 'equation':
        return '<pre>' + esc(p.tex) + '</pre>'
      case 'pageLink':
      case 'syncedPage':
      case 'linkedDatabase':
      case 'button':
        return '<p>↗ ' + ref(p.page, p.title) + '</p>'
      case 'starterAction':
        return '<p>' + link(p.url, 'Original in Notion') + '</p>'
      case 'toc':
        return (
          '<nav>' +
          page.blocks
            .filter((a) => a.type === 'heading')
            .map((h) => '<p><a href="#' + esc(h.id) + '">' + inline(h.content) + '</a></p>')
            .join('') +
          '</nav>'
        )
      case 'table':
        return (
          '<div class="scroll"><table>' +
          b.content.rows
            .map((r: any, i: number) => {
              const tag = i < (b.content.headerRows || 0) ? 'th' : 'td'
              return (
                '<tr>' +
                r.cells.map((c: any) => '<' + tag + '>' + inline(c) + '</' + tag + '>').join('') +
                '</tr>'
              )
            })
            .join('') +
          '</table></div>' +
          nested
        )
      case 'file':
      case 'image':
      case 'audio':
      case 'video': {
        const item = asset(p.url)
        const name = esc(p.name || item?.name || b.type)
        let media = ''
        if (item && b.type === 'image' && item.type.startsWith('image/'))
          media = '<img alt="' + name + '" src="' + item.uri + '">'
        else if (item && ['audio', 'video'].includes(b.type) && item.type.startsWith(b.type + '/'))
          media = '<' + b.type + ' controls preload="metadata" src="' + item.uri + '"></' + b.type + '>'
        else media = '<span class="attachment">' + link(p.url || '', name) + '</span>'
        return (
          '<figure>' +
          media +
          (p.caption ? '<figcaption>' + esc(p.caption) + '</figcaption>' : '') +
          '</figure>' +
          nested
        )
      }
      default:
        return '<p>' + body + '</p>' + nested
    }
  }
  function render(blocks: Block[]): string {
    let group = '',
      text = ''
    for (const b of blocks) {
      const tag = b.type === 'numberedListItem' ? 'ol' : b.type === 'bulletListItem' ? 'ul' : ''
      if (group !== tag) {
        if (group) text += '</' + group + '>'
        if (tag) text += '<' + tag + '>'
        group = tag
      }
      if (scope && b.id && b.type !== 'heading') text += '<a id="' + esc(b.id) + '"></a>'
      text += blockHtml(b)
    }
    return text + (group ? '</' + group + '>' : '')
  }
  const show = (v: Value, field?: { type: string; format?: string }): string => {
    if (Array.isArray(v)) return v.map((k) => (field?.type === 'relation' ? ref(k) : show(k))).join(', ')
    if (typeof v === 'boolean') return v ? '✓ Yes' : 'No'
    if (typeof v === 'number') return esc(formatNumber(v, field?.format))
    if (typeof v === 'string' && isLink(v)) return link(v, esc(asset(v)?.name || v))
    return esc(v)
  }
  let details = ''
  if (page.db) {
    const fields = page.db.fields
    const rows = scope
      ? (scope.children.get(page.id) ?? [])
          .filter((p) => p.kind === 'row')
          .map((r) => ({
            id: r.id,
            title: r.title,
            properties: Object.fromEntries(fields.map((f) => [f.name, scope.get(r, f.name)])),
          }))
      : db.query(page.id, {}, '', 0, Number.MAX_SAFE_INTEGER).rows
    details =
      '<div class="scroll"><table><thead><tr><th>' +
      esc(page.db.title) +
      '</th>' +
      fields.map((f) => '<th>' + esc(f.name) + '</th>').join('') +
      '</tr></thead><tbody>' +
      rows
        .map(
          (r) =>
            '<tr><td>' +
            (scope ? ref(r.id, r.title) : esc(r.title)) +
            '</td>' +
            fields.map((f) => '<td>' + show(r.properties[f.name], f) + '</td>').join('') +
            '</tr>',
        )
        .join('') +
      '</tbody></table></div>'
  } else if (Object.keys(page.props).length) {
    const cfg = page.parent ? db.summary(page.parent)?.db : undefined
    const get = scope?.get ?? calculator(db.list())
    const fields = cfg?.fields || Object.keys(page.props).map((name) => ({ name, type: 'text' }))
    details =
      '<dl>' +
      fields.map((f) => '<dt>' + esc(f.name) + '</dt><dd>' + show(get(page, f.name), f) + '</dd>').join('') +
      '</dl>'
  }
  const art = asset(page.cover)?.uri || (cover && cover(page.cover))
  const icon = asset(page.icon)?.uri || symbolUri(page.icon)
  const title = esc(page.title || 'Untitled')
  const banner = art
    ? '<div class="cover"><img style="object-position:' +
      coverPosition(page.coverFocus) +
      '" src="' +
      esc(art) +
      '" alt=""></div>'
    : ''
  const front = page.icon
    ? '<div class="icon">' + (icon ? '<img alt="" src="' + icon + '">' : esc(page.icon)) + '</div>'
    : ''
  const style = [page.wide ? 'wide' : '', page.small ? 'small' : '', page.font].join(' ')
  const policy = scope
    ? "default-src 'none'; style-src 'unsafe-inline'; img-src data: 'self' file:; media-src data: 'self' file:; base-uri 'none'; form-action 'none'"
    : "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src data:; base-uri 'none'; form-action 'none'"
  const links = page.titleLinks?.map((o) => link(o.url, esc(o.label))).join(' ') || ''
  return (
    '<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><title>' +
    title +
    '</title><style>' +
    styling +
    '</style></head><body>' +
    (scope?.top || '') +
    banner +
    '<article class="' +
    esc(style) +
    '">' +
    front +
    '<h1>' +
    title +
    '</h1>' +
    links +
    details +
    render(page.blocks) +
    (scope?.bottom || '') +
    '</article></body></html>'
  )
}
