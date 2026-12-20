import { build } from 'esbuild'
import { copyFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { writeGuide } from './guide.mjs'
import { assets } from './art.mjs'
mkdirSync('dist', { recursive: true })
mkdirSync('build', { recursive: true })
const tap = 'build/folio-mac-audio'
const swiftTap = 'desktop/MacAudio.swift'
if (!existsSync(tap) || statSync(swiftTap).mtimeMs >= statSync(tap).mtimeMs)
  execFileSync('/usr/bin/swiftc', ['-O', '-target', 'arm64-apple-macos13.0', swiftTap, '-o', tap], {
    stdio: 'inherit',
  })
execFileSync('/usr/bin/codesign', ['--verify', '--strict', tap])
const nativeReader = 'build/folio-read'
const readerSource = 'desktop/ReadDocument.swift'
if (!existsSync(nativeReader) || statSync(readerSource).mtimeMs >= statSync(nativeReader).mtimeMs) {
  execFileSync(
    '/usr/bin/swiftc',
    ['-O', '-target', 'arm64-apple-macos13.0', readerSource, '-o', nativeReader],
    { stdio: 'inherit' },
  )
}
execFileSync('/usr/bin/codesign', ['--verify', '--strict', nativeReader])
if (!process.argv.includes('--quick')) {
  assets()
  writeGuide()
  execFileSync('iconutil', ['-c', 'icns', 'build/Folio.iconset', '-o', 'build/Folio.icns'])
}
copyFileSync('ui/index.html', 'dist/index.html')
const shared = { bundle: true, logLevel: 'info', legalComments: 'linked', minify: !process.env.FOLIO_DEBUG }
await Promise.all([
  build({
    ...shared,
    platform: 'node',
    define: { 'import.meta.dirname': '__dirname' },
    format: 'cjs',
    target: 'node22',
    entryPoints: {
      main: 'desktop/main.ts',
      preload: 'desktop/preload.ts',
      'folio-mcp': 'core/mcp.ts',
      'folio-cli': 'core/cli.ts',
      'clip-host': 'desktop/clip-host.ts',
    },
    outdir: 'dist',
    outExtension: { '.js': '.cjs' },
    external: ['electron', 'original-fs'],
  }),
  build({
    ...shared,
    platform: 'browser',
    external: ['folio-app://*'],
    format: 'iife',
    target: 'chrome136',
    jsx: 'automatic',
    entryPoints: ['ui/App.tsx'],
    outfile: 'dist/ui.js',
    assetNames: 'assets/[name]-[hash]',
    loader: { '.woff': 'file', '.woff2': 'file', '.ttf': 'file', '.svg': 'dataurl', '.png': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLimit: 5,
  }),
])
