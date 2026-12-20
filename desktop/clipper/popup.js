// Executed only in the tab the user invokes the extension on. No remote code, background worker or page requests.
function captureArticle() {
  const urlFor = (value) => {
    try {
      const url = new URL(value, location.href)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return ''
      // Leave login, tracking and transient query data in the browser.
      for (const [key, val] of Array.from(url.searchParams)) {
        if (!['v', 'id', 'article', 'page', 'p'].includes(key) || !/^[a-zA-Z0-9_.-]{1,90}$/.test(val))
          url.searchParams.delete(key)
      }
      if (!/^#[a-z0-9_-]{1,90}$/i.test(url.hash)) url.hash = ''
      return url.toString().replaceAll('(', '%28').replaceAll(')', '%29')
    } catch {
      return ''
    }
  }
  const escape = (s) => s.replace(/([\\*_\[\]`])/g, '\\$1')
  const max = 250000
  const selection = getSelection()?.toString()?.trim() || ''
  const root =
    [...document.querySelectorAll('article,main,[role="main"]')]
      .filter((el) => el.checkVisibility?.() !== false && el.innerText?.trim())
      .sort(
        (a, b) => b.matches('article') - a.matches('article') || b.innerText.length - a.innerText.length,
      )[0] || document.body
  let nodes = 0,
    size = 0,
    partial = false
  function walk(node, depth = 0) {
    if (++nodes > 38000 || depth > 100 || size >= max) {
      partial = true
      return ''
    }
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.data.replace(/\s+/g, ' ')
      size += value.length
      return escape(value.slice(0, max))
    }
    if (
      node.nodeType !== Node.ELEMENT_NODE ||
      node.matches(
        'head,meta,script,style,template,noscript,svg,iframe,embed,object,input,select,textarea,button,form,dialog,video,audio,nav,footer,aside,[hidden],[aria-hidden="true"],[inert],[contenteditable="true"],[role="navigation"],[role="dialog"],[data-private]',
      )
    )
      return ''
    const style = getComputedStyle(node)
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return ''
    const tag = node.tagName
    if (tag === 'BR') return '\n'
    if (tag === 'IMG') return node.alt ? ' ' + escape(node.alt) + ' ' : ''
    if (tag === 'PRE') {
      const source = node.innerText.slice(0, max)
      size += source.length
      return '\n\n```\n' + source.replaceAll('```', '`` `') + '\n```\n\n'
    }
    let inner = ''
    for (const child of node.childNodes) {
      inner += walk(child, depth + 1)
      if (nodes > 38000 || size >= max || inner.length > max) {
        partial = true
        break
      }
    }
    const value = inner.trim()
    if (!value) return inner ? ' ' : ''
    if (/^H[1-6]$/.test(tag)) return '\n\n' + '#'.repeat(Math.min(3, +tag[1])) + ' ' + value + '\n\n'
    if (tag === 'A') {
      const href = node.hasAttribute('href') ? urlFor(node.href) : ''
      if (href && href.length < 4096) return '[' + value + '](' + href + ')'
    }
    if (['B', 'STRONG'].includes(tag)) return '**' + value + '**'
    if (['EM', 'I'].includes(tag)) return '*' + value + '*'
    if (tag === 'BLOCKQUOTE') return '\n\n> ' + value.replace(/\n/g, '\n> ') + '\n\n'
    if (tag === 'LI') return '\n' + (node.parentElement?.tagName === 'OL' ? '1. ' : '- ') + value
    if (tag === 'TD' || tag === 'TH') return value + ' · '
    if (tag === 'TR') return '\n' + value.replace(/ ·$/, '') + '\n'
    return ['P', 'DIV', 'SECTION', 'MAIN', 'ARTICLE', 'UL', 'OL', 'FIGURE', 'TABLE'].includes(tag)
      ? '\n\n' + value + '\n\n'
      : inner
  }
  const raw = root
    ? walk(root)
        .trim()
        .replace(/\n{3,}/g, '\n\n')
    : ''
  return {
    url: urlFor(location.href),
    title: document.title.slice(0, 500),
    article: raw.slice(0, max),
    selection: escape(selection).slice(0, max),
    selectionPartial: selection.length > max,
    partial: partial || raw.length > max,
  }
}
const el = (key) => document.getElementById(key)
const save = el('save'),
  title = el('title'),
  kind = el('kind'),
  statusText = el('status')
let data
function describe() {
  const length = (data[kind.value] || '').length
  const partial =
    kind.value === 'article' ? data.partial : kind.value === 'selection' ? data.selectionPartial : false
  statusText.textContent =
    (partial ? 'Partial text · ' : '') +
    (length ? length.toLocaleString('en-GB') + ' characters · ' : '') +
    'Choose where to save it in Folio.'
}
async function load() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) throw Error()
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: captureArticle,
  })
  if (!result.url) throw Error()
  data = result
  el('website').textContent = new URL(data.url).hostname
  title.value = data.title
  kind.querySelector('[value="selection"]').disabled = !data.selection
  kind.querySelector('[value="article"]').disabled = !data.article
  kind.value = data.selection ? 'selection' : data.article ? 'article' : 'link'
  kind.addEventListener('change', describe)
  describe()
  save.disabled = false
}
save.addEventListener('click', async () => {
  save.disabled = true
  try {
    const clip = {
      title: title.value.trim(),
      url: data.url,
      content: data[kind.value] || '',
      truncated:
        kind.value === 'article' ? data.partial : kind.value === 'selection' ? data.selectionPartial : false,
      format: 'markdown',
    }
    const result = await chrome.runtime.sendNativeMessage('uk.folio.clipper', { action: 'review', clip })
    if (result?.ok) {
      statusText.textContent = result.opened
        ? 'Ready for review in Folio.'
        : 'In Folio, use File → Pending web clips to review.'
      save.textContent = 'Sent to this Mac'
      return
    }
    statusText.textContent = 'Open File → Pending web clips in Folio, then try a shorter selection.'
  } catch {
    statusText.textContent = 'Open Folio → File → Set up Web Clipper to connect this browser.'
  }
  save.disabled = false
})
load().catch(() => {
  statusText.textContent = 'Open a regular web page and click the Folio extension again.'
})
