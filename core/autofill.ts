import type { Field, Value } from './types'
export const fillTasks = ['summary', 'actions', 'translate', 'custom', 'categorise'] as const
export type FillOptions = { task: (typeof fillTasks)[number]; instruction?: string }
export const taskNames: Record<FillOptions['task'], string> = {
  summary: 'Summary',
  actions: 'Action items',
  translate: 'Translation',
  custom: 'Custom instruction',
  categorise: 'Choose from options',
}
export const fillTypes = ['text', 'select', 'multi_select', 'status']
export const fillLimit = 8
export type RowRef = { id: string; expected_revision: number }
export type FillTarget = {
  database: string
  expected_revision: number
  property: string
  replace_existing?: boolean
}
export type FillRequest = FillTarget & { rows: RowRef[]; settings?: FillOptions }
export type FillEdit = RowRef & { value: string | string[] }
export type FillItem = RowRef & {
  title: string
  before: Value
  value: string | string[] | null
  truncated: boolean
  excerpt?: string
  reason?: string
}
export type FillPreview = FillTarget & { items: FillItem[]; settings: FillOptions; rules: string[] }
export function defaultFill(f: Field): FillOptions {
  return f.type === 'text' ? { task: 'summary' } : { task: 'categorise' }
}
export function canFill(f: Field) {
  return fillTypes.includes(f.type) && (f.type === 'text' || !!f.options?.some((v) => v.trim()))
}
export function hasValue(v: Value | undefined) {
  return v !== null && v !== undefined && v !== '' && (!Array.isArray(v) || v.length > 0)
}
export function checkOptions(f: Field, choice: FillOptions) {
  if (!canFill(f)) throw Error('Choose text or a property with named options.')
  if (!choice || !fillTasks.includes(choice.task) || (f.type === 'text') === (choice.task === 'categorise'))
    throw Error('Choose an available autofill task for this property.')
  const instruction = (choice.instruction ?? '').trim()
  if (instruction.length > 1200) throw Error('Use up to 1,200 characters for your instruction.')
  if (choice.task === 'translate' && (!instruction || instruction.length > 80))
    throw Error('Enter a target language, up to 80 characters.')
  if (choice.task === 'custom' && !instruction) throw Error('Describe what you want Glimmer to write.')
  return { task: choice.task, ...(instruction ? { instruction } : {}) }
}
export function normaliseFill(f: Field, raw: unknown): string | string[] {
  if (!canFill(f)) throw Error('Choose a supported property.')
  const clean = (v: unknown) => {
    if (typeof v !== 'string' || !v.trim()) throw Error('No suggestion')
    if (v.includes('\0') || v.length > 12000) throw Error('Choose a shorter answer.')
    return v.trim()
  }
  if (f.type === 'text') return clean(raw)
  const option = (v: unknown) => {
    const key = clean(v)
    const exact = f.options?.find((s) => s === key)
    if (exact) return exact
    const matches = f.options!.filter((s) => s.toLowerCase().trim() === key.toLowerCase())
    if (matches.length !== 1) throw Error('Choose an existing option.')
    return matches[0]
  }
  if (f.type === 'multi_select') {
    const list = Array.isArray(raw) ? raw : [raw]
    if (!list.length) throw Error('No suggestion')
    return [...new Set(list.map(option))]
  }
  return option(raw)
}
