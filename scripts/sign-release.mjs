// Usage: node scripts/sign-release.mjs <asset-directory> <release-notes-text-file>
// Set FOLIO_SIGNING_KEY to the absolute path of the private Ed25519 PEM outside the checkout.
import { readFileSync, writeFileSync, readdirSync, lstatSync } from 'node:fs'
import { join, resolve, isAbsolute } from 'node:path'
import { createHash, sign, verify } from 'node:crypto'
const [dir, file] = process.argv.slice(2)
const pem = process.env.FOLIO_SIGNING_KEY
if (
  !pem ||
  !isAbsolute(pem) ||
  resolve(pem).startsWith(process.cwd() + '/') ||
  !lstatSync(pem).isFile() ||
  lstatSync(pem).mode & 0o077
)
  throw Error('Choose a private signing key outside this checkout with mode 0600.')
const key = JSON.parse(readFileSync('desktop/release-key.json', 'utf8')).key
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const notes = readFileSync(file, 'utf8').trim()
if (!notes || notes.length > 3000) throw Error('Use up to 3,000 characters of plain text.')
const suffix = version + '-mac-arm64.zip'
const assets = readdirSync(dir)
  .sort()
  .filter(
    (name) =>
      name === 'Folio-' + suffix ||
      (/^Folio-Patch-\d+\.\d+\.\d+-to-/.test(name) && name.split('-to-')[1] === suffix),
  )
  .map((name) => {
    const bytes = readFileSync(join(dir, name))
    return { name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  })
if (!assets.some((a) => a.name === 'Folio-' + suffix)) throw Error('Missing full Mac download.')
const payload = JSON.stringify({ version, notes, assets })
const signature = sign(null, Buffer.from(payload), readFileSync(pem))
if (!verify(null, Buffer.from(payload), key, signature))
  throw Error('The key does not match the release public key.')
writeFileSync(
  join(dir, 'folio-updates.json'),
  JSON.stringify({ payload, signature: signature.toString('base64') }) + '\n',
  { flag: 'wx' },
)
console.log('Signed release', version, 'assets', assets.length)
