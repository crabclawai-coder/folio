import type { Database, Field, Page, Summary, Value } from './types'

export function linkValues(value: Value | undefined): string[] {
  if (value == null || value === '') return []
  if (!Array.isArray(value) || value.some((i) => typeof i !== 'string'))
    throw Error('Relation values must be a list of page IDs')
  return value
}
export function assertPairingUnchanged(before: Database, after: Database) {
  for (const [one, two] of [
    [before, after],
    [after, before],
  ]) {
    for (const field of one.fields) {
      if (!field.paired) continue
      const partner = two.fields.find((f) => f.name === field.name)
      if (
        field.type !== 'relation' ||
        partner?.type !== 'relation' ||
        partner?.paired !== field.paired ||
        partner.relation !== field.relation
      )
        throw Error('Disconnect the two-way relation before changing its name or type.')
    }
  }
}
type Contents = Pick<Page | Summary, 'id' | 'props' | 'parent'>
function edges(rows: Contents[], field: Field, reverse = false) {
  const result = new Set<string>()
  for (const r of rows)
    for (const id of linkValues(r.props[field.name])) {
      result.add(reverse ? id + '/' + r.id : r.id + '/' + id)
    }
  return result
}
/** Some Notion schemas expose only target databases. A pair is inferred only when each
 * direction has exactly one non-empty, exact inverse. Never assume from field names. */
export function inferPairs(schema: Map<string, Database>, rows: Contents[]) {
  const targets = new Map<Field, Field>()
  const byParent = new Map<string, Contents[]>()
  for (const row of rows) {
    if (!row.parent) continue
    if (!byParent.has(row.parent)) byParent.set(row.parent, [])
    byParent.get(row.parent)!.push(row)
  }
  for (const [id, config] of schema) {
    for (const field of config.fields) {
      if (field.type !== 'relation' || !field.relation) continue
      const other = schema.get(field.relation)
      if (!other) continue
      const current = edges(byParent.get(id) || [], field)
      if (!current.size) continue
      const matches = other.fields.filter((f) => {
        if (f === field || f.type !== 'relation' || f.relation !== id) return false
        const inverse = edges(byParent.get(field.relation!) || [], f, true)
        return inverse.size === current.size && [...current].every((key) => inverse.has(key))
      })
      if (matches.length === 1) targets.set(field, matches[0])
    }
  }
  let paired = 0
  for (const [field, other] of targets) {
    if (targets.get(other) === field) {
      field.paired = other.name
      paired++
    }
  }
  return paired / 2
}
