import { build } from 'esbuild'
import { resolve, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
const root = process.argv[2]
if (!root) throw Error('Specify an existing workspace to check')
const db = new DatabaseSync(join(root, 'workspace.sqlite'), { readOnly: true })
const { outputFiles } = await build({
  stdin: {
    contents: `import {schema} from './ui/Editor.tsx'
import {BlockNoteEditor} from '@blocknote/core'
export function validate(blocks){
 const editor=BlockNoteEditor.create({schema,initialContent:blocks})
 const document=editor.document
 editor._tiptapEditor.destroy()
 return document
}`,
    resolveDir: resolve('.'),
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  loader: { '.css': 'empty', '.svg': 'dataurl' },
  write: false,
  banner: {
    js: "import{createRequire as createFolioRequire}from'node:module';const require=createFolioRequire(import.meta.url);",
  },
})
const { writeFileSync } = await import('node:fs')
writeFileSync('build/check-schema.mjs', outputFiles[0].contents)
const { validate } = await import('../build/check-schema.mjs')
let count = 0,
  issues = 0,
  parts = 0
const causes = new Map()
function diagnose(blocks, i, path = '') {
  try {
    validate(blocks)
    return
  } catch (e) {
    let reason = String(e.cause?.message || e.message)
      .replace(/(: |\s\{|\s"|, | > ).*$/s, '')
      .slice(0, 75)
    if (!causes.has(reason))
      console.log(
        'Issue',
        i,
        path,
        'type',
        blocks.length === 1 ? blocks[0].type : blocks.length,
        'reason',
        reason,
        'at',
        (e.cause?.stack || e.stack)
          .split('\n')
          .filter((x) => x.startsWith('    at '))[0]
          ?.slice(-100),
      )
    causes.set(reason, (causes.get(reason) || 0) + 1)
    if (blocks.length > 1) blocks.forEach((b, j) => diagnose([b], i, path + '/' + j))
    else if (blocks[0]?.children?.length) diagnose(blocks[0].children, i, path + '+')
  }
}
for (const [i, r] of db.prepare('SELECT data FROM pages').all().entries()) {
  const p = JSON.parse(r.data)
  if (!p.blocks.length) continue
  count++
  parts += p.blocks.length
  try {
    validate(p.blocks)
  } catch (e) {
    issues++
    diagnose(p.blocks, i)
  }
}
db.close()
console.log(
  'Checked',
  count,
  'nonempty documents and',
  parts,
  'top-level blocks',
  issues,
  'documents with issues',
)
assert.equal(issues, 0)
