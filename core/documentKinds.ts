export type DocumentType = 'pdf' | 'image' | 'text'
export function documentType(name: string): DocumentType | undefined {
  if (/\.pdf$/i.test(name)) return 'pdf'
  if (/\.(?:jpe?g|png|tiff?|heic|heif|webp)$/i.test(name)) return 'image'
  if (/\.(?:txt|md|markdown|csv|tsv|json|srt|vtt|log)$/i.test(name)) return 'text'
}
export function readableFile(f: { name: string; size: number }) {
  const kind = documentType(f.name)
  return kind && f.size > 0 && f.size <= (kind === 'text' ? 8 : 50) * 1024 * 1024
}
export type ReadResult = {
  text: string
  pages: number
  visited: number
  recognised: number
  empty: number
  truncated: boolean
}
export type FileText = ReadResult & {
  file_id: string
  title: string
  url: string
  parent: string
  notice?: string
}
export type Reference = {
  id: string
  title: string
  file_id?: string
  url?: string
  notice?: string
  revision?: number
  view?: string
  count?: number
  rows?: { id: string; title: string; rev: number }[]
  excerpt?: string
}
