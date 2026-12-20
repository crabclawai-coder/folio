import { app, type BrowserWindow } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { join } from 'node:path'
let active: { win: BrowserWindow; proc: ChildProcessWithoutNullStreams; paused: boolean } | undefined
export function endAudio(win?: BrowserWindow) {
  if (!active || (win && active.win !== win)) return
  const { proc } = active
  active = undefined
  proc.stdin.end()
  setTimeout(() => {
    if (proc.exitCode === null && !proc.killed) proc.kill()
  }, 1800).unref()
}
export function pauseAudio(win: BrowserWindow, paused: boolean) {
  if (active?.win === win) active.paused = paused
}
export function startAudio(win: BrowserWindow, consent: boolean) {
  if (active || !win.isFocused() || consent !== true || !app.isPackaged)
    throw Error('Start Mac audio from the installed Folio meeting window after confirming consent.')
  return new Promise<number>((resolve, reject) => {
    const proc = spawn(join(process.resourcesPath, 'folio-mac-audio'), ['--record-output'], {
      stdio: 'pipe',
      env: { PATH: '/usr/bin:/bin' },
    })
    active = { win, proc, paused: false }
    let pending = Buffer.alloc(0),
      rate = 0,
      ready = false
    const fail = () => {
      clearTimeout(timer)
      clearTimeout(limit)
      const error =
        'Mac audio stopped. Check System Settings → Privacy & Security → Screen & System Audio Recording, or use the microphone only.'
      if (!ready) reject(Error(error))
      if (active?.proc !== proc) return
      endAudio(win)
      if (ready && !win.isDestroyed() && !win.webContents.isDestroyed())
        win.webContents.send('folio:event', 'audioStopped', error)
    }
    const timer = setTimeout(fail, 45000),
      limit = setTimeout(fail, 2 * 60 * 60 * 1000)
    proc.on('error', fail)
    proc.on('close', fail)
    proc.stdin.on('error', fail)
    proc.stdout.on('data', (data: Buffer) => {
      if (active?.proc !== proc || win.isDestroyed()) return
      pending = Buffer.concat([pending, data])
      if (!rate && pending.length >= 4) {
        rate = pending.readUInt32LE()
        pending = pending.subarray(4)
        if (rate < 8000 || rate > 192000) {
          fail()
          return
        }
      }
      if (!rate || pending.length < 4 * Math.round(rate / 20)) return
      if (!ready) {
        ready = true
        clearTimeout(timer)
        resolve(rate)
      }
      const size = pending.length - (pending.length % 4)
      if (!active.paused)
        win.webContents.send('folio:event', 'macSamples', pending.subarray(0, size).toString('base64'))
      pending = pending.subarray(size)
    })
  })
}
