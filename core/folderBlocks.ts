import { isLocalFile, type Page, type Block } from './types'
export function managedFile(b: Block): string | undefined {
  if (
    !['image', 'video', 'audio', 'file'].includes(b.type) ||
    !b.props?.url ||
    b.children?.length ||
    b.props.caption
  )
    return
  return isLocalFile(b.props.url) ? b.props.url : undefined
}
export function folderItems(p: Page) {
  return p.blocks.map(managedFile).filter((url): url is string => !!url)
}
