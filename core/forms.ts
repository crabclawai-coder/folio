import {
  computedTypes,
  stringValue,
  type Database,
  type FormQuestion,
  type Field,
  type Values,
  type View,
} from './types'
import type { Workspace } from './store'
export function formFields(db: Database, view: View) {
  const fields = new Map(db.fields.filter((f) => !computedTypes.includes(f.type)).map((f) => [f.name, f]))
  const all = view.visible
    ? [...new Set(view.visible)].flatMap((key) => fields.get(key) ?? [])
    : [...fields.values()]
  return all
}
export function optionsFor(field: Field) {
  if (field.type === 'checkbox') return ['true', 'false']
  if (['select', 'multi_select', 'status'].includes(field.type))
    return [...new Set(field.options || [])].filter(Boolean)
  return []
}
export function verifyForm(db: Database, view: View) {
  if (view.type !== 'form') return
  const all = formFields(db, view)
  const names = new Set(db.fields.map((f) => f.name))
  names.add(db.title)
  const seen = new Set<string>()
  for (const q of view.form?.questions || []) {
    if (!names.has(q.field) || seen.has(q.field)) throw Error('Choose each form property once.')
    seen.add(q.field)
    if (q.when && (q.field === db.title || !names.has(q.when.field)))
      throw Error('Use an earlier choice as the condition.')
  }
  for (let i = 0; i < all.length; i++) {
    const q = view.form?.questions?.find((q) => q.field === all[i].name)
    if (!q?.when) continue
    const prior = all.slice(0, i).find((f) => f.name === q.when!.field)
    if (!prior || !optionsFor(prior).includes(q.when.is))
      throw Error(
        'For “' + q.field + '”, choose a valid option from a question above it or clear the condition.',
      )
  }
}
export function questionsFor(db: Database, view: View, props: Values = {}) {
  const info = new Map((view.form?.questions || []).map((q) => [q.field, q]))
  const label = (field: string) => info.get(field)?.label?.trim() || field
  const available = new Set<string>()
  const questions = formFields(db, view).map((f) => {
    const q: FormQuestion = info.get(f.name) ?? { field: f.name }
    const when = q.when
    const value = when
      ? (props[when.field] ??
        (db.fields.find((f) => f.name === when.field)?.type === 'checkbox' ? false : null))
      : null
    const visible =
      !when ||
      (available.has(when.field) &&
        (Array.isArray(value) ? value.includes(when.is) : stringValue(value) === when.is))
    if (visible) available.add(f.name)
    return {
      ...q,
      label: label(f.name),
      type: f.type,
      property: f,
      visible,
      required: !!view.required?.includes(f.name),
    }
  })
  return {
    title: { label: label(db.title), help: info.get(db.title)?.help, field: db.title, required: true },
    questions,
  }
}
export function responseData(db: Database, view: View, title: string, props: Values) {
  if (view.type !== 'form') throw Error('Choose a form view.')
  if (!title.trim()) throw Error('Enter a title for the response.')
  const active = questionsFor(db, view, props).questions.filter((q) => q.visible)
  const missing = active.filter(
    (q) =>
      q.required && (q.type === 'checkbox' ? props[q.field] !== true : !stringValue(props[q.field]).trim()),
  )
  if (missing.length) throw Error('Complete ' + missing.map((q) => q.label).join(', ') + '.')
  const answers: Values = {}
  for (const q of active) {
    if (!Object.hasOwn(props, q.field)) continue
    const value = props[q.field]
    const valid = optionsFor(q.property)
    if (value != null && value !== '') {
      if (q.type === 'checkbox' && typeof value !== 'boolean')
        throw Error('Use true or false for ' + q.label + '.')
      if (['files', 'relation', 'multi_select'].includes(q.type) !== Array.isArray(value))
        throw Error('Check the answer format for ' + q.label + '.')
      if (valid.length && (Array.isArray(value) ? value : [String(value)]).some((v) => !valid.includes(v)))
        throw Error('Choose a listed option for ' + q.label + '.')
      if (q.type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(stringValue(value)))
        throw Error('Check the email address for ' + q.label + '.')
    }
    answers[q.field] = value
  }
  return { title: title.trim(), props: answers }
}
export function readForm(db: Workspace, id: string, viewId: string, props: Values = {}) {
  const record = db.get(id)
  const schema = record.db,
    view = schema?.views.find((v) => v.id === viewId)
  if (!schema || view?.type !== 'form') throw Error('Select an existing form view.')
  const { title, questions } = questionsFor(schema, view, props)
  const { questions: settings, ...copy } = view.form || {}
  return {
    id: record.id,
    rev: record.rev,
    view_id: view.id,
    locked: !!record.locked,
    heading: view.name === 'Form' ? record.title : view.name,
    ...copy,
    title,
    questions: questions.map(({ property, ...q }) => ({
      ...q,
      options: property.options,
      relation: property.relation,
    })),
  }
}
export function submitForm(
  db: Workspace,
  id: string,
  viewId: string,
  revision: number,
  title: string,
  props: Values,
) {
  return db.transaction(() => {
    const owner = db.get(id)
    if (owner.rev !== revision) throw Error('The form changed. Review it and submit again.')
    const schema = owner.db,
      view = schema?.views.find((v) => v.id === viewId)
    if (!schema || view?.type !== 'form') throw Error('Select an existing form view.')
    const result = responseData(schema, view, title, props)
    if (Object.keys(props).some((k) => !Object.hasOwn(result.props, k)))
      throw Error('Submit answers only for visible questions.')
    return db.create({ parent: owner.id, ...result })
  })
}
