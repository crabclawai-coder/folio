import { dateHref } from './mentions'
import { editPassage } from './content'
import { block, parseMarkdown, walkBlocks, blocksText } from './blocks'
import { type Attachment } from './store'
import { fileBlock } from './transfer'
import {
  fieldTypes,
  makeView,
  pageUrl,
  stringValue,
  titleCase,
  viewTypes,
  type Block,
  type Database,
  type Field,
  type Filter,
  type FilterNode,
  type Values,
  type View,
} from './types'
export interface NotionFetch {
  id: string
  title: string
  text: string
  page_last_edited_at?: string
  full_width?: boolean
  small_text?: boolean
}
export interface Spec {
  key: string
  title: string
  source: string
  schema: Record<string, any>
  views: any[]
}
export interface Mapping {
  ids: Set<string>
  aliases: Map<string, { page: string; view?: string }>
  files: Map<string, Attachment>
  titles: Map<string, string>
  missing: Set<string>
  unknown: Set<string>
}
export const notionId = (s: string = '') =>
  String(s)
    .match(/[\da-f]{8}-?[\da-f]{4}-?[\da-f]{4}-?[\da-f]{4}-?[\da-f]{12}/i)?.[0]
    ?.replaceAll('-', '')
    .toLowerCase() || ''
const decode = (s: string) =>
  s
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&nbsp;', ' ')
const attr = (s: string, k: string) => decode(s.match(new RegExp('(?:^|\\s)' + k + '="([^"]*)"'))?.[1] || '')
export const pageBody = (p?: NotionFetch) => p?.text?.match(/<content>\s*([\s\S]*?)\s*<\/content>/)?.[1] || ''
export function pageInfo(p?: NotionFetch) {
  const text = p?.text || '',
    tag = text.match(/<(?:database|page) url="[^"]+"[^>]*>/)?.[0] || ''
  let props: Record<string, any> = {}
  try {
    props = JSON.parse(text.match(/<properties>\s*([\s\S]*?)\s*<\/properties>/)?.[1] || '{}')
  } catch {}
  const date = p?.page_last_edited_at || text.match(/as of ([0-9TZ:.\-]+):\n/)?.[1]
  const icon = attr(tag, 'icon')
  return { props, date, icon: icon.includes('://') ? '' : icon }
}
export const sourceUrl = (key: string) => 'https://app.notion.com/p/' + key
function localUrl(href: string, map: Mapping) {
  const id = notionId(href)
  if (/^https:\/\/(?:app\.)?notion\.(?:so|com)\//i.test(href) && map.ids.has(id))
    return pageUrl(map.aliases.get(id)?.page || id)
  return href
}
function inlineMarkup(text: string, map: Mapping) {
  return decode(
    text
      .replace(/<mention\b([^>]*)>([\s\S]*?)<\/mention>/g, (_, attrs, label) => {
        const url = attr(attrs, 'url'),
          id = notionId(url)
        const name = (label || map.titles.get(id) || 'Page').replace(/[\[\]]/g, '')
        return url ? '[' + name + '](' + localUrl(url, map) + ')' : name
      })
      .replace(/<mention\b([^>]*)\/>/g, (_, attrs) => {
        const url = attr(attrs, 'url'),
          id = notionId(url)
        return map.ids.has(id)
          ? '[' + (map.titles.get(id) || 'Page') + '](' + localUrl(url, map) + ')'
          : attr(attrs, 'name') || 'Mention'
      })
      .replace(/<date\b([^>]*)\/>/g, (_, attrs) => {
        const when = (side: string) =>
          [attr(attrs, side), attr(attrs, side + '-time')].filter(Boolean).join(' ')
        const label =
          when('start') +
          (attr(attrs, 'end') ? ' – ' + when('end') : '') +
          (attr(attrs, 'time-zone') ? ' (' + attr(attrs, 'time-zone') + ')' : '')
        if (attr(attrs, 'end')) return label
        try {
          const href = dateHref({
            day: attr(attrs, 'start'),
            time: attr(attrs, 'start-time') || undefined,
            zone: attr(attrs, 'time-zone') || undefined,
          })
          return '[' + label + '](' + href + ')'
        } catch {
          return label
        }
      })
      .replace(/<\/(b|strong|i|em|del|s)><\1>/gi, '')
      .replace(/<(b|strong|i|em|del|s)>([\s\S]*?)<\/\1>/gi, (_all, key, body) => {
        const mark = /^(b|strong)$/i.test(key) ? '**' : /^(i|em)$/i.test(key) ? '*' : '~~'
        return body.trim()
          ? (body.match(/^\s*/)?.[0] || '') + mark + body.trim() + mark + (body.match(/\s*$/)?.[0] || '')
          : body
      })
      .replace(/<\/?code>/gi, '`')
      .replace(/<\/?(?:u|span|p|label)(?: [^>]*)?>/gi, '')
      .replace(/<br\s*\/?>/gi, '  \n')
      .replace(
        /<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gi,
        (_, href, label) => '[' + label + '](' + localUrl(href, map) + ')',
      )
      .replace(
        /\]\((https:\/\/(?:app\.)?notion\.(?:so|com)\/[^\s)]+)\)/gi,
        (_, href) => '](' + localUrl(href, map) + ')',
      ),
  )
}
export function titleLinks(raw: string, map: Mapping) {
  if (!raw?.includes('](')) return undefined
  const found: { label: string; url: string }[] = []
  walkBlocks(parseMarkdown(inlineMarkup(raw, map)), (b) => {
    if (!Array.isArray(b.content)) return
    for (const item of b.content)
      if (item.type === 'link') {
        found.push({ url: item.href, label: item.content.map((t: any) => t.text).join('') || item.href })
      }
  })
  return found.length ? found : undefined
}
const special =
  /^<(\/?)(columns?|tabs?|callout|toggle|page|database|image|video|audio|file|embed|pdf|table-of-contents|meeting-notes(?:-section-\w+)?|unknown)(?=[ >\/])([^>]*?)>(.*)$/i
/** Preserve hierarchy, captions and local links. Treat unrecognised markup as text. */
export function notionBlocks(raw: string, map: Mapping): Block[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  let pos = 0
  function parse(until = '', depth = 0): Block[] {
    if (depth > 34) throw Error('Source nesting exceeded the import limit')
    const out: Block[] = []
    let pending: string[] = [],
      fence = false
    const colours: { quote: string; styles: Record<string, string> }[] = []
    const flush = () => {
      const text = pending.join('\n').trim()
      if (text) {
        try {
          const parsed = parseMarkdown(text)
          for (const mark of colours) {
            // Keep the text unchanged when repeated words cannot be isolated reliably.
            try {
              editPassage(parsed, mark)
            } catch {}
          }
          out.push(...parsed)
        } catch {
          out.push(block('paragraph', text))
        }
      }
      pending = []
      colours.length = 0
    }
    while (pos < lines.length) {
      const line = lines[pos++],
        trim = line.trim()
      if (/^```|^~~~/.test(trim)) {
        fence = !fence
        pending.push(line)
        continue
      }
      if (fence) {
        pending.push(line)
        continue
      }
      const match = trim.match(special)
      if (!match) {
        for (const match of line.matchAll(
          /<span color="(gray|blue|red|green|pink|orange|brown|yellow|purple)(_bg)?">([^<]+)<\/span>/g,
        )) {
          colours.push({
            quote: decode(match[3]),
            styles: { [match[2] ? 'backgroundColor' : 'textColor']: match[1] },
          })
        }
        pending.push(inlineMarkup(line, map))
        continue
      }
      const [, ending, key, attrs, tail] = match
      if (ending) {
        if (key === until) {
          flush()
          return out
        }
        continue
      }
      flush()
      const single = attrs.trimEnd().endsWith('/'),
        inline = tail.endsWith('</' + key + '>')
      if (key === 'table-of-contents') {
        out.push(block('toc'))
        continue
      }
      if (key === 'unknown') {
        const kind = attr(attrs, 'alt') || 'block',
          url = attr(attrs, 'url')
        map.unknown.add(kind + ' ' + url)
        const label = blocksText(out.slice(-1)).trim()
        const action =
          label === 'Onboard your agent to Notion'
            ? 'guide'
            : label === 'Create your first project'
              ? 'templates'
              : label === 'Invite collaborators'
                ? 'export'
                : ''
        if (kind === 'button' && action && url.startsWith('https://app.notion.com/')) {
          out.push(block('starterAction', undefined, { action, url }))
        } else out.push(...parseMarkdown('[Open original ' + kind + ' in Notion](' + url + ')'))
        continue
      }
      if (['page', 'database', 'image', 'video', 'audio', 'file', 'embed', 'pdf'].includes(key)) {
        let label = inline ? tail.slice(0, -(key.length + 3)) : tail
        if (!single && !inline) {
          const close = '</' + key + '>'
          const next = lines.findIndex((s, i) => i >= pos && s.trim() === close)
          if (next !== -1) {
            label += '\n' + lines.slice(pos, next).join('\n')
            pos = next + 1
          }
        }
        label = inlineMarkup(label.trim(), map)
        if (key === 'page' || key === 'database') {
          const url = attr(attrs, 'url'),
            id = notionId(url),
            alias = map.aliases.get(id)
          if (map.ids.has(id)) {
            const page = alias?.page || id,
              title = map.titles.get(page) || label || 'Untitled'
            const linked = key === 'database' && (alias || attr(attrs, 'inline') === 'true')
            out.push(
              block(linked ? 'linkedDatabase' : 'pageLink', undefined, {
                page,
                title,
                ...(alias?.view ? { view: alias.view } : {}),
              }),
            )
          } else if (url) out.push(...parseMarkdown('[' + (label || 'Original page') + '](' + url + ')'))
        } else {
          const ref = attr(attrs, 'source'),
            file = map.files.get(ref)
          if (file) {
            const b = fileBlock(file)
            b.props = { ...b.props, caption: label }
            out.push(b)
          } else if (ref) {
            if (ref.startsWith('notion-file-block://')) map.missing.add(ref)
            const url = ref.startsWith('/') ? 'https://www.notion.com' + ref : ref
            out.push(...parseMarkdown('[' + (label || 'Original ' + key) + '](' + url + ')'))
          }
        }
        continue
      }
      const children = single
        ? []
        : inline
          ? parseMarkdown(inlineMarkup(tail.slice(0, -(key.length + 3)), map))
          : parse(key, depth + 1)
      if (key === 'columns') {
        const columns = children.filter((c) => c.type === 'column')
        if (columns.length >= 2) out.push(block('columnList', undefined, {}, columns))
        else out.push(...columns.flatMap((b) => b.children ?? []))
        out.push(...children.filter((c) => c.type !== 'column'))
      } else if (key === 'column') {
        // The editor disallows a column list as a direct child of a column.
        // A transparent container keeps a nested grid editable in its original place.
        const contents = children.map((b) =>
          b.type === 'columnList' ? block('nestedColumns', undefined, {}, [b]) : b,
        )
        out.push(
          block(
            'column',
            undefined,
            { width: Math.max(0.1, Number(attr(attrs, 'ratio')) / 50 || 1) },
            contents.length ? contents : [block('paragraph', '')],
          ),
        )
      } else if (key === 'tabs') {
        out.push(block('tabGroup', undefined, {}, children))
      } else if (['callout', 'toggle', 'tab'].includes(key)) {
        const first = children[0]
        const text = first && ['paragraph', 'heading'].includes(first.type) ? children.shift()!.content : []
        const icon = attr(attrs, 'icon')
        if (key === 'callout') {
          const tint = attr(attrs, 'color').replace('_bg', '')
          out.push(
            block('callout', text, { icon: icon || '💡', backgroundColor: tint || 'default' }, children),
          )
        } else {
          const spans = icon ? [{ type: 'text', text: icon + ' ', styles: {} }, ...text] : text
          const heading =
            key === 'toggle' && /^h[1-6]$/.test(attr(attrs, 'heading'))
              ? Number(attr(attrs, 'heading')[1])
              : 0
          if (heading) out.push(block('heading', spans, { level: heading, isToggleable: true }, children))
          else out.push(block(key === 'tab' ? 'tabPanel' : 'toggleListItem', spans, {}, children))
        }
      } else out.push(...children)
    }
    flush()
    return out
  }
  return parse()
}
const ops: Record<string, Filter['op']> = {
  enum_is: 'is',
  status_is: 'is',
  string_is: 'is',
  status_is_not: 'is not',
  string_contains: 'contains',
  number_greater_than: 'after',
  number_less_than: 'before',
  string_is_not: 'is not',
  enum_is_not: 'is not',
  is_empty: 'empty',
  is_not_empty: 'not empty',
  checkbox_is: 'is',
}
export function convertFilter(f: any): FilterNode | undefined {
  if (f.type === 'group') {
    const children = f.filters.map(convertFilter).filter(Boolean)
    if (
      children.length &&
      children.every((c: Filter) => c.field === children[0].field && c.op === 'is') &&
      f.operator === 'or'
    )
      return {
        field: children[0].field,
        op: 'one of',
        value: children.map((c: Filter) => stringValue(c.value)),
      }
    if (children.length) return { match: f.operator === 'or' ? 'or' : 'and', filters: children }
    return undefined
  }
  const op = ops[f.operator],
    value = f.value?.value
  if (!op || (value == null && !['empty', 'not empty'].includes(op))) return undefined
  return { field: f.property, op, value }
}
export function buildDatabase(spec: Spec, all: Spec[], aliases: Mapping['aliases']): Database {
  const { schema } = spec,
    fields: Field[] = []
  const title = Object.keys(schema).find((k) => schema[k].type === 'title') || 'Name'
  const ordering = [...new Set<string>([...(spec.views[0]?.displayProperties ?? []), ...Object.keys(schema)])]
  for (const name of ordering) {
    const s = schema[name]
    if (!s || name === title) continue
    const f: Field = { name, type: (fieldTypes as readonly string[]).includes(s.type) ? s.type : 'text' }
    if (f.type === 'number' && s.number_format) f.format = s.number_format
    if (f.type === 'select' || f.type === 'multi_select' || f.type === 'status') {
      const options =
        s.type === 'status'
          ? ['to_do', 'in_progress', 'complete'].flatMap((group) => s.groups?.[group] || [])
          : s.options || []
      f.options = options.map((o: any) => o.name)
      f.colours = Object.fromEntries(options.map((o: any) => [o.name, o.color]))
      if (s.groups) f.complete = (s.groups.complete || []).map((o: any) => o.name)
    }
    if (f.type === 'relation') f.relation = all.find((o) => o.source === s.dataSourceUrl)?.key
    if (f.type === 'rollup') {
      f.aggregation = s.aggregation || 'count'
      f.source =
        Object.keys(schema).find((k) => schema[k].propertyUrl === s.relationPropertyUrl) ||
        Object.keys(schema).find((k) => schema[k].type === 'relation')
      f.target = '$title'
    }
    fields.push(f)
  }
  const views: View[] = []
  for (const owner of all.filter((s) => s.source === spec.source)) {
    const alias = owner.key !== spec.key
    for (const raw of owner.views) {
      const type = viewTypes.includes(raw.type) ? raw.type : 'table'
      const name = raw.name || titleCase(type)
      const id = notionId(raw.url)
      const filters = (raw.advancedFilter?.filters ?? raw.simpleFilters?.map((o: any) => o.filter) ?? [])
        .map(convertFilter)
        .filter(Boolean)
      const groups = (list?: Array<string | null>) => list?.map((v) => v ?? '')
      const v: View = {
        ...makeView(type, fields, name),
        id,
        group: raw.groupBy?.property,
        visible: raw.displayProperties?.filter((k: string) => k !== title),
        groupOrder: groups(raw.groupBy?.groupOrder),
        hiddenGroups: groups(raw.groupBy?.hiddenGroups),
        groupSort: raw.groupBy?.sort?.type,
        hideEmpty: raw.groupBy?.hideEmptyGroups,
        filters,
        match: raw.advancedFilter?.operator || 'and',
        sorts: raw.sorts?.map((s: any) => ({ field: s.property, desc: s.direction === 'descending' })),
        widths: raw.columnWidths,
      }
      if (alias) v.sourcePage = owner.key
      if (!views.some((x) => x.id === id)) views.push(v)
      if (alias && !aliases.has(owner.key)) aliases.set(owner.key, { page: spec.key, view: id })
    }
  }
  return {
    title,
    collection: notionId(spec.source) || undefined,
    fields,
    views: views.length ? views : [makeView('table', fields)],
    task: /tasks?$/i.test(spec.title),
  }
}
export function parseValue(v: any): any {
  if (typeof v === 'string' && v.startsWith('[') && v.endsWith(']'))
    try {
      return JSON.parse(v)
    } catch {}
  return v
}
export function rowProps(row: Record<string, any>, db: Database, map: Mapping): Values {
  const out: Values = {}
  for (const f of db.fields) {
    let v = parseValue(row[f.name])
    if (f.type === 'date') {
      v = row['date:' + f.name + ':start'] || v
      const end = row['date:' + f.name + ':end']
      if (v && end) v += '/' + end
    }
    if (v == null) continue
    switch (f.type) {
      case 'relation':
        v = (Array.isArray(v) ? v : [v]).map((link: string) => notionId(link)).filter(Boolean)
        break
      case 'multi_select':
        v = Array.isArray(v) ? v : [String(v)]
        break
      case 'checkbox':
        v = v === true || v === 1 || /^(?:checked|true|yes|__yes__|1)$/i.test(v)
        break
      case 'number':
        v = v === '' ? null : typeof v === 'number' ? v : Number.isFinite(+v) ? +v : v
        break
      case 'person':
        if (Array.isArray(v)) v = v.map((o) => (typeof o === 'string' ? o : o.name || o.id)).join(', ')
        break
      case 'rollup':
        continue
      case 'text':
      case 'url':
        v = inlineMarkup(String(v), map)
        break
    }
    out[f.name] = v != null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v
  }
  return out
}
