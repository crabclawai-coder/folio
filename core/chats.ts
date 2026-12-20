import { block, parseMarkdown } from './blocks'
import type { Workspace } from './store'
import { resolveSource } from './context'
import { isLocalFile, uid, type Summary } from './types'
export function isChat(p?: Pick<Summary, 'source'> | null) {
  return !!p?.source?.startsWith('folio:chat:')
}
export type ChatTurn = { question: string; answer: string; sources?: string[] }
export function saveChat(
  db: Workspace,
  turns: ChatTurn[],
  options: { id?: string; rev?: number; title?: string } = {},
) {
  return db.transaction(() => {
    const before = options.id ? db.get(options.id) : undefined
    if (before && (!isChat(before) || before.rev !== options.rev))
      throw Error('This conversation changed. Reopen its page or save a separate chat.')
    if (!turns.length || turns.length > 100) throw Error('Choose between 1 and 100 turns.')
    const blocks = before ? [...before.blocks] : []
    for (const turn of turns) {
      if (!turn.question?.trim() || !turn.answer?.trim())
        throw Error('A saved turn needs both a question and an answer.')
      if (blocks.length) blocks.push(block('divider'))
      blocks.push(block('heading', turn.question.trim(), { level: 2 }), ...parseMarkdown(turn.answer))
      for (const source of new Set(turn.sources || [])) {
        if (isLocalFile(source)) {
          const f = db.attachments().find((file) => file.url === source)
          if (!f) throw Error('A source attachment is no longer available.')
          blocks.push(block('file', undefined, { name: f.name, url: f.url }))
          continue
        }
        const { p, view, key } = resolveSource(db, source)
        if (p.id === before?.id) continue
        if (view)
          blocks.push(
            block('paragraph', [
              {
                type: 'link',
                href: key,
                content: [{ type: 'text', text: (p.title || 'Untitled') + ' / ' + view.name, styles: {} }],
              },
            ]),
          )
        else blocks.push(block('pageLink', undefined, { page: p.id, title: p.title || 'Untitled' }))
      }
    }
    if (before) return db.update(before.id, { blocks }, options.rev)
    return db.create({
      title: options.title?.trim() || turns[0].question.trim().slice(0, 90),
      source: 'folio:chat:' + uid(),
      icon: '💬',
      blocks,
    })
  })
}
