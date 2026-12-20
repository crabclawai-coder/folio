import { patternText } from './patterns'
import { dateFunction } from './formula-dates'
import type { Value } from './types'

/** Immutable syntax trees are shared between rows. No access to the JavaScript object graph. */
type Expr =
  | { kind: 'literal'; value: Cell }
  | { kind: 'ref' | 'word'; name: string }
  | { kind: 'apply'; name: string; args: Expr[] }
type Cell = string | number | boolean | null | Cell[]
type Bindings = Map<string, Cell>
type Lookup = (name: string) => Value
export type Fragment = { text: string; marks: string[]; href?: string }
export type FormulaContext = {
  rich?: Fragment[]
  related?: (id: string, name: string) => Value
  row?: string
}
const rank: Record<string, number> = {
  or: 1,
  '||': 1,
  and: 2,
  '&&': 2,
  '==': 3,
  '=': 3,
  '!=': 3,
  '>': 4,
  '>=': 4,
  '<': 4,
  '<=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
  '^': 7,
}
const apply = (name: string, args: Expr[]): Expr => ({ kind: 'apply', name, args })
const memo = new Map<string, Expr>()
// A single bracketed label is Folio's property shorthand. Numeric, quoted or comma-separated items are list literals.
const tokenPattern =
  /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[(?!\s*(?:['"\[\]]|-?\d|true\b|false\b|null\b))[^\[\],]+\]|(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|==|!=|<=|>=|&&|\|\||[^\s]/g
const readString = (token: string) =>
  token
    .slice(1, -1)
    .replace(/\\(.)/g, (_m, k) => (k === 'n' ? '\n' : k === 't' ? '\t' : k === 'r' ? '\r' : k))
export function parseFormula(source: string) {
  if (source.length > 4000) throw Error('Formula too long')
  const previous = memo.get(source)
  if (previous) return previous
  const tokens = source.match(tokenPattern) ?? []
  let position = 0
  const peek = () => tokens[position] ?? ''
  const require = (s: string) => {
    if (tokens[position++] !== s) throw Error('Expected ' + s)
  }
  const params = (end: string, level: number) => {
    const args: Expr[] = []
    if (peek() !== end)
      for (;;) {
        args.push(expression(0, level + 1))
        if (peek() !== ',') break
        position++
      }
    require(end)
    return args
  }
  function expression(min: number, depth: number): Expr {
    if (depth > 64) throw Error('Too many nested operations')
    const token = tokens[position++]
    if (!token) throw Error('Missing value')
    let item: Expr
    if (token === '(') {
      item = expression(0, depth + 1)
      require(')')
    } else if (token === '[') item = apply('list', params(']', depth))
    else if (token === '-' || token === '!' || token === '+' || (token === 'not' && peek() !== '('))
      item = apply(token === '-' ? 'negate' : token === '+' ? 'tonumber' : 'not', [expression(8, depth + 1)])
    else if (/^(?:\d|\.\d)/.test(token)) item = { kind: 'literal', value: Number(token) }
    else if (/^['"]/.test(token) && token.length >= 2) item = { kind: 'literal', value: readString(token) }
    else if (token[0] === '[') item = { kind: 'ref', name: token.slice(1, -1) }
    else if (!/^[A-Za-z_]\w*$/.test(token)) throw Error('Unexpected ' + token)
    else if (peek() === '(') {
      position++
      item = apply(token.toLowerCase(), params(')', depth))
    } else if (['true', 'false', 'null'].includes(token))
      item = { kind: 'literal', value: token === 'null' ? null : token === 'true' }
    else item = { kind: 'word', name: token }
    while (peek() === '.') {
      position++
      const method = tokens[position++]
      if (!/^[A-Za-z_]\w*$/.test(method || '')) throw Error('Choose a function after the dot.')
      require('(')
      item = apply(method.toLowerCase(), [item, ...params(')', depth)])
    }
    while (Object.hasOwn(rank, peek()) && rank[peek()] >= min) {
      const op = tokens[position++]
      item = apply(op, [item, expression(rank[op] + (op === '^' ? 0 : 1), depth + 1)])
    }
    if (!min && peek() === '?') {
      position++
      const yes = expression(0, depth + 1)
      require(':')
      item = apply('if', [item, yes, expression(0, depth + 1)])
    }
    return item
  }
  const tree = expression(0, 0)
  if (position !== tokens.length) throw Error('Unexpected ' + peek())
  if (memo.size >= 256) memo.delete(memo.keys().next().value!)
  memo.set(source, tree)
  return tree
}
export function renameFormula(
  source: string,
  from: string,
  to: string,
  relationNames: string[] = [],
  local = true,
) {
  const matches = Array.from(source.matchAll(tokenPattern))
  const tokens = matches.map((m) => m[0])
  const calls: number[] = []
  const closing = new Map<number, number>()
  const relates = (end: number): boolean => {
    const token = tokens[end] || ''
    if (token.startsWith('[')) return relationNames.includes(token.slice(1, -1))
    if (token !== ')') return relationNames.includes(token)
    const i = closing.get(end)
    if (i === undefined) return false
    if (tokens[i - 1]?.toLowerCase() === 'prop' && i + 2 === end && tokens[i - 2] !== '.')
      return relationNames.includes(readString(tokens[i + 1]))
    if (
      tokens[i - 2] === '.' &&
      ['first', 'last', 'at', 'slice', 'filter', 'sort', 'reverse', 'unique', 'find'].includes(
        tokens[i - 1]?.toLowerCase(),
      )
    )
      return relates(i - 3)
    return false
  }
  function target(position: number) {
    if (!relationNames.length) return false
    if (tokens[position] !== 'current') return relates(position)
    for (const i of calls.toReversed()) {
      if (!['map', 'filter', 'find', 'findindex', 'every', 'some'].includes(tokens[i - 1]?.toLowerCase()))
        continue
      if (tokens[i - 2] === '.') return relates(i - 3)
      if (tokens[i + 1]?.toLowerCase() === 'prop') return relates(i + 4)
      return relates(i + 1)
    }
    return false
  }
  const output: string[] = []
  let start = 0
  for (const [i, match] of matches.entries()) {
    const s = match[0],
      position = match.index!
    const prev = (n: number) => matches[i - n]?.[0]
    const quoted = /^['"]/.test(s)
    let replace = ''
    if (s === '(') calls.push(i)
    if (s === ')' && calls.length) closing.set(i, calls.pop()!)
    if (local && s === '[' + from + ']') replace = 'prop(' + JSON.stringify(to) + ')'
    else if (
      quoted &&
      readString(s) === from &&
      prev(1) === '(' &&
      prev(2)?.toLowerCase() === 'prop' &&
      (prev(3) === '.' ? target(i - 4) : local)
    )
      replace = JSON.stringify(to)
    else if (
      local &&
      s === from &&
      /^[A-Za-z_]\w*$/.test(from) &&
      !['index', 'current', 'true', 'false', 'null'].includes(s) &&
      prev(1) !== '.' &&
      matches[i + 1]?.[0] !== '(' &&
      !/\blets?\s*\(/i.test(source)
    )
      replace = 'prop(' + JSON.stringify(to) + ')'
    if (replace) {
      output.push(source.slice(start, position), replace)
      start = position + s.length
    }
  }
  return output.join('') + source.slice(start)
}
const text = (x: Cell | undefined): string => (Array.isArray(x) ? x.map(text).join(', ') : String(x ?? ''))
const list = (x: Cell | undefined): Cell[] => (Array.isArray(x) ? x : x == null ? [] : [x])
const empty = (x: Cell | undefined) => x == null || x === '' || (Array.isArray(x) && x.length === 0)
const compare = (a: Cell, b: Cell) => {
  if (a === b) return 0
  if (a == null || b == null) return a == null ? -1 : 1
  if (typeof a === 'number' || typeof b === 'number') return Number(a) - Number(b)
  return text(a).localeCompare(text(b), 'en-GB', { numeric: true, sensitivity: 'base' })
}
function bounded(x: Cell) {
  if (typeof x === 'number' && !Number.isFinite(x))
    throw Error('This calculation does not give a finite number.')
  if (typeof x === 'string' && x.length > 32768) throw Error('Formula result is too long')
  if (Array.isArray(x) && x.length > 5000) throw Error('Too many list items')
  return x
}
function standard(name: string, args: Cell[], ctx: FormulaContext): Cell {
  const [a = null, b = null, c = null] = args
  const n = Number(a),
    s = text(a),
    t = text(b)
  const numbers = () =>
    args
      .flat()
      .filter((x) => x != null)
      .map(Number)
  const ordered = () => numbers().sort((a, b) => a - b)
  switch (name) {
    case 'list':
      return args
    case 'prop':
      if (args.length !== 2 || !ctx.related) throw Error('Choose a related page and a property.')
      return ctx.related(s, t)
    case 'id':
      return s || ctx.row || ''
    case 'name':
      return (ctx.related && ctx.related(s, '$title')) || s
    case 'empty':
      return empty(a)
    case 'not':
      return !a
    case 'negate':
      return -n
    case 'add':
    case '+':
      return typeof a === 'string' || typeof b === 'string' ? s + t : n + Number(b)
    case 'subtract':
    case '-':
      return n - Number(b)
    case 'multiply':
    case '*':
      return n * Number(b)
    case 'divide':
    case '/':
      return n / Number(b)
    case 'mod':
    case '%':
      return n % Number(b)
    case 'pow':
    case '^':
      return n ** Number(b)
    case 'greater':
    case '>':
      return compare(a, b) > 0
    case 'largereq':
    case '>=':
      return compare(a, b) >= 0
    case 'smaller':
    case '<':
      return compare(a, b) < 0
    case 'smallereq':
    case '<=':
      return compare(a, b) <= 0
    case 'equal':
    case '=':
    case '==':
      return compare(a, b) === 0
    case 'unequal':
    case '!=':
      return compare(a, b) !== 0
    case 'tonumber':
      return n
    case 'abs':
      return Math.abs(n)
    case 'floor':
      return Math.floor(n)
    case 'ceil':
      return Math.ceil(n)
    case 'round':
      return Number(n.toFixed(Math.max(0, Math.min(12, Number(b) || 0))))
    case 'sign':
      return Math.sign(n)
    case 'sqrt':
      return Math.sqrt(n)
    case 'cbrt':
      return Math.cbrt(n)
    case 'log10':
      return Math.log10(n)
    case 'log2':
      return Math.log2(n)
    case 'ln':
      return Math.log(n)
    case 'exp':
      return Math.exp(n)
    case 'pi':
      return Math.PI
    case 'e':
      return Math.E
    case 'min':
    case 'max':
      return ordered().at(name === 'min' ? 0 : -1) ?? null
    case 'mean':
    case 'average':
    case 'sum': {
      const values = numbers()
      const sum = values.reduce((x, y) => x + y, 0)
      return name === 'sum' ? sum : values.length ? sum / values.length : null
    }
    case 'median': {
      const values = ordered(),
        middle = values.length >> 1
      return values.length
        ? values.length % 2
          ? values[middle]
          : (values[middle - 1] + values[middle]) / 2
        : null
    }
    case 'format':
      return s
    case 'formatnumber': {
      const type = t.toLowerCase()
      const scale = c == null ? undefined : Math.max(0, Math.min(12, Number(c)))
      const opts: Intl.NumberFormatOptions = { minimumFractionDigits: scale, maximumFractionDigits: scale }
      if (type === 'percent') opts.style = 'percent'
      else if (/^[a-z]{3}$/.test(type)) {
        opts.style = 'currency'
        opts.currency = type.toUpperCase()
      }
      return n.toLocaleString('en-GB', opts)
    }
    case 'match':
    case 'test':
    case 'replace':
    case 'replaceall':
      return patternText(name, s, t, text(c))
    case 'style':
    case 'unstyle':
    case 'link':
      return s
    case 'lower':
      return s.toLowerCase()
    case 'upper':
      return s.toUpperCase()
    case 'trim':
      return s.trim()
    case 'repeat': {
      const count = Math.trunc(Number(b))
      if (count < 0 || count > 32768 || s.length * count > 32768) throw Error('Text is too long to repeat')
      return s.repeat(count)
    }
    case 'substring':
      return s.substring(Number(b), c == null ? undefined : Number(c))
    case 'length':
      return Array.isArray(a) ? a.length : s.length
    case 'contains':
      return Array.isArray(a) ? a.includes(b) : s.includes(t)
    case 'includes':
      return list(a).includes(b)
    case 'at':
      return list(a).at(Number(b)) ?? null
    case 'first':
      return list(a).at(0) ?? null
    case 'last':
      return list(a).at(-1) ?? null
    case 'reverse':
      return list(a).slice().reverse()
    case 'sort':
      return list(a).slice().sort(compare)
    case 'unique':
      return Array.from(new Set(list(a)))
    case 'flat':
      return list(a).flat()
    case 'slice':
      return (Array.isArray(a) ? a : s).slice(Number(b), c == null ? undefined : Number(c))
    case 'concat':
      return args.some(Array.isArray) ? args.flat() : args.map(text).join('')
    case 'join':
      if ((list(a).length - 1) * t.length > 32768) throw Error('Joined list is too long')
      return list(a).map(text).join(t)
    case 'split':
      return s.split(t, 5001)
    default:
      return dateFunction(name, s, t, text(c))
  }
}

export function formula(source: string, get: Lookup, ctx: FormulaContext = {}): Value {
  const tree = parseFormula(source)
  let remaining = 50000,
    output = 2_000_000
  // Keep list formatting separate from the plain values used by filters and calculations.
  const layouts = new WeakMap<Cell[], Fragment[][]>()
  function account(value: Cell) {
    bounded(value)
    output -= typeof value === 'string' ? value.length : 1
    if (output < 0) throw Error('Too much data in this formula')
    if (Array.isArray(value)) for (const v of value) account(v)
  }
  function evaluate(expr: Expr, vars: Bindings, depth = 0, rich?: Fragment[]): Cell {
    if (--remaining < 0 || depth > 80) throw Error('Calculation is too complex')
    const step = (child: Expr, scope = vars) => evaluate(child, scope, depth + 1)
    const pass = (child: Expr, scope = vars) => evaluate(child, scope, depth + 1, rich)
    function resolve(): Cell {
      if (expr.kind === 'literal') return expr.value
      if (expr.kind === 'word' && vars.has(expr.name)) return vars.get(expr.name)!
      if (expr.kind !== 'apply') return get(expr.name)
      const { name, args } = expr
      if (rich && (name === 'list' || (name === 'map' && args.length === 2))) {
        const groups: Fragment[][] = []
        function capture(child: Expr, scope: Bindings) {
          const parts: Fragment[] = []
          groups.push(parts)
          return evaluate(child, scope, depth + 1, parts)
        }
        const values =
          name === 'list'
            ? args.map((item) => capture(item, vars))
            : list(step(args[0])).map((v, i) =>
                capture(args[1], new Map(vars).set('current', v).set('index', i)),
              )
        if (groups.reduce((n, g) => n + g.length + 1, 0) <= 2000) {
          layouts.set(values, groups)
          groups.forEach((group, i) => {
            if (i) rich.push({ text: ', ', marks: [] })
            rich.push(...group)
          })
        }
        return values
      }
      if (rich && name === 'join' && args.length === 2) {
        const values = evaluate(args[0], vars, depth + 1, [])
        const separator = step(args[1])
        const joined = standard(name, [values, separator], ctx)
        const groups = Array.isArray(values) && layouts.get(values)
        if (groups)
          groups.forEach((group, i) => {
            if (i) rich.push({ text: text(separator), marks: [] })
            rich.push(...group)
          })
        return joined
      }
      if (rich && ['style', 'unstyle', 'link', 'concat', '+', 'add'].includes(name)) {
        const parts: Fragment[] = []
        const styling = ['style', 'unstyle', 'link'].includes(name)
        const vals = args.map((item, i) =>
          styling && i ? step(item) : evaluate(item, vars, depth + 1, parts),
        )
        const result = standard(name, vals, ctx)
        if (
          typeof result === 'string' &&
          parts.map((p) => p.text).join('') === result &&
          parts.length < 2000
        ) {
          const marks = vals.slice(1).map(text)
          for (const p of parts) {
            if (name === 'style') p.marks = [...new Set([...p.marks, ...marks])].slice(-16)
            if (name === 'unstyle') p.marks = marks.length ? p.marks.filter((s) => !marks.includes(s)) : []
            if (name === 'link') p.href = marks[0]
            rich.push(p)
          }
        }
        return result
      }
      if (name === 'prop' && args.length === 1) return get(text(step(args[0])))
      if (name === 'if') {
        if (args.length < 2 || args.length > 3) throw Error('Use if(condition, yes, no)')
        return step(args[0]) ? pass(args[1]) : args[2] ? pass(args[2]) : null
      }
      if (name === 'ifs') {
        for (let i = 0; i + 1 < args.length; i += 2) if (step(args[i])) return pass(args[i + 1])
        return args.length % 2 ? pass(args.at(-1)!) : null
      }
      if (name === 'and' || name === '&&') return args.every((item) => Boolean(step(item)))
      if (name === 'or' || name === '||') return args.some((item) => Boolean(step(item)))
      if (name === 'let' || name === 'lets') {
        if (args.length < 3 || args.length % 2 !== 1 || (name === 'let' && args.length !== 3))
          throw Error('Use let(variable, value, expression)')
        const local = new Map(vars)
        for (let i = 0; i + 1 < args.length; i += 2) {
          const identifier = args[i]
          if (identifier.kind !== 'word') throw Error('Choose an unquoted variable name')
          local.set(identifier.name, step(args[i + 1], local))
        }
        return pass(args.at(-1)!, local)
      }
      if (name === 'sort' && args.length === 2) {
        const entries = list(step(args[0]))
        return entries
          .map((value, i) => ({
            value,
            key: step(args[1], new Map(vars).set('current', value).set('index', i)),
          }))
          .sort((a, b) => compare(a.key, b.key))
          .map((e) => e.value)
      }
      if (['map', 'filter', 'find', 'findindex', 'some', 'every'].includes(name)) {
        if (args.length !== 2) throw Error('Use a list and an expression with current')
        const entries = list(step(args[0]))
        const run = (current: Cell, index: number) =>
          step(args[1], new Map(vars).set('current', current).set('index', index))
        if (name === 'filter') return entries.filter(run)
        if (name === 'find') return entries.find(run) ?? null
        if (name === 'findindex') return entries.findIndex(run)
        if (name === 'some') return entries.some(run)
        if (name === 'every') return entries.every(run)
        return entries.map(run)
      }
      return standard(
        name,
        args.map((item) => step(item)),
        ctx,
      )
    }
    const before = rich?.length
    const result = resolve()
    account(result)
    if (rich && before === rich.length) rich.push({ text: text(result), marks: [] })
    return result
  }
  const value = evaluate(tree, new Map(), 0, ctx.rich)
  return Array.isArray(value) ? value.map(text) : value
}
