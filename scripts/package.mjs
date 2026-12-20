import { packager } from '@electron/packager'
import { readFileSync, writeFileSync, cpSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const dir = resolve('build/app')
mkdirSync(dir, { recursive: true })
writeFileSync(
  join(dir, 'package.json'),
  JSON.stringify({
    name: pkg.name,
    productName: pkg.productName,
    version: pkg.version,
    main: pkg.main,
    description: pkg.description,
  }),
)
cpSync('dist', join(dir, 'dist'), { recursive: true })
const licences = []
for (const [path, info] of Object.entries(JSON.parse(readFileSync('package-lock.json', 'utf8')).packages)) {
  if (!path.startsWith('node_modules/') || info.dev || !existsSync(path)) continue
  const legalFiles = readdirSync(path).filter(
    (name) => /^(licen[cs]e|copying|notice)/i.test(name) && statSync(join(path, name)).isFile(),
  )
  if (!legalFiles.length) throw Error('Missing licence for ' + path)
  licences.push(
    path.slice(13) + ' · ' + info.version,
    ...legalFiles.map((file) => readFileSync(join(path, file), 'utf8')),
  )
}
writeFileSync('build/DEPENDENCIES.txt', licences.join('\n\n'))
const [output] = await packager({
  dir,
  name: 'Folio',
  platform: 'darwin',
  arch: 'arm64',
  out: resolve('out'),
  overwrite: true,
  electronVersion: pkg.devDependencies.electron,
  appBundleId: 'uk.folio.localworkspace',
  appCategoryType: 'public.app-category.productivity',
  appVersion: pkg.version,
  icon: resolve('build/Folio.icns'),
  prune: false,
  asar: true,
  extraResource: [
    resolve('assets/lucide-LICENSE.txt'),
    resolve('LICENSE'),
    resolve('NOTICE.txt'),
    resolve('build/DEPENDENCIES.txt'),
    resolve('docs/Folio.html'),
    resolve('build/folio-read'),
    resolve('build/folio-mac-audio'),
  ],
  protocols: [{ name: 'Folio page link', schemes: ['folio'] }],
  extendInfo: {
    NSAudioCaptureUsageDescription:
      'Include audio playing on this Mac when you explicitly choose Mac audio for a meeting.',
    NSMicrophoneUsageDescription: 'Record a meeting on this Mac when you choose Start recording.',
    NSHighResolutionCapable: true,
    NSHumanReadableCopyright: 'Folio • GPL-3.0-only',
  },
})
const app = join(output, 'Folio.app')
cpSync(join(output, 'LICENSE'), join(app, 'Contents/Resources/ELECTRON-LICENSE.txt'))
cpSync(join(output, 'LICENSES.chromium.html'), join(app, 'Contents/Resources/LICENSES.chromium.html'))
execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' })
console.log('Verified', app)
