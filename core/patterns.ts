import { RE2JS } from 're2js'
const cache = new Map<string, RE2JS>()
export function patternText(operation: string, source: string, expression: string, replacement: string) {
  if (expression.length > 512 || source.length > 32768 || replacement.length > 4096)
    throw Error('Narrow the regular expression or its input.')
  let p = cache.get(expression)
  if (!p) {
    try {
      p = RE2JS.compile(expression)
    } catch {
      throw Error('Invalid or unsupported RE2 pattern. Check the expression and escaping.')
    }
    if (cache.size >= 24) cache.clear()
    cache.set(expression, p)
  }
  const match = p.matcher(source)
  if (operation === 'test') return match.find()
  const hits: string[] = []
  let start = 0,
    result = ''
  while (match.find()) {
    if (operation === 'match') {
      if (hits.length >= 5000) throw Error('Too many matches')
      hits.push(match.group(0) || '')
      continue
    }
    result += source.slice(start, match.start())
    for (let i = 0; i < replacement.length; i++) {
      if (replacement[i] === '$' && replacement[i + 1] === '$') {
        result += '$'
        i++
      } else if (replacement[i] === '$' && /[0-9&]/.test(replacement[i + 1] || '')) {
        const part = replacement[++i]
        const index = part === '&' ? 0 : Number(part)
        if (index > match.groupCount()) throw Error('Missing capture group')
        result += match.group(index) ?? ''
      } else result += replacement[i]
      if (result.length > 32768) throw Error('Formula result is too long')
    }
    start = match.end()
    if (operation === 'replace') break
  }
  return operation === 'match' ? hits : result + source.slice(start)
}
