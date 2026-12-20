import { labelSources } from './channels'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync, readFileSync, mkdtempSync, rmSync, openSync, closeSync, statSync } from 'node:fs'
import { type Workspace } from './store'
import { mediaType } from './transfer'
const tools = join(homedir(), 'Library', 'Application Support', 'Folio', 'Speech')
const ffmpeg = '/opt/homebrew/bin/ffmpeg'
const model = join(tools, 'ggml-small.bin'),
  engine = join(tools, 'whisper-cli')
export function speechAvailable() {
  return [ffmpeg, engine, model].every((path) => existsSync(path))
}
let active: AbortController | undefined
export function cancelSpeech() {
  active?.abort()
}
export async function transcribe(db: Workspace, reference: string, language = 'en') {
  if (!speechAvailable()) throw Error('The local speech model is unavailable on this Mac.')
  if (active) throw Error('Another transcription is running. Finish that first.')
  const id = reference.replace(/^folio-asset:\/\/files\//, '').split('/')[0]
  const { file, path } = db.file(id)
  if (!/^(audio|video)\//.test(mediaType(file.name))) throw Error('Choose an audio or video attachment.')
  if (!['en', 'auto'].includes(language)) throw Error('Choose English or automatic language detection.')
  const dir = mkdtempSync(join(db.root, '.speech-'))
  const dual = file.name.endsWith('.channels.weba')
  const wave = join(dir, 'audio.wav'),
    out = join(dir, 'speech')
  const controller = (active = new AbortController())
  const timer = setTimeout(() => controller.abort(), 14 * 60 * 1000)
  const execute = async (program: string, args: string[], error: string, input?: number) => {
    if (controller.signal.aborted) throw Error('Transcription stopped')
    await new Promise<void>((resolve, reject) => {
      const child = spawn(program, args, {
        signal: controller.signal,
        cwd: dir,
        stdio: input !== undefined ? ['ignore', 'ignore', 'ignore', input] : 'ignore',
        env: { PATH: '/opt/homebrew/bin:/usr/bin:/bin', HOME: homedir(), TMPDIR: dir, LANG: 'en_GB.UTF-8' },
      })
      child.on('error', (e) => reject(Error(e.name === 'AbortError' ? 'Transcription stopped' : error)))
      child.on('close', (code) => (code === 0 ? resolve() : reject(Error(error))))
    })
  }
  try {
    // Only the selected file descriptor is a permitted input. Never follow remote URLs or playlist references.
    const fd = openSync(path, 'r')
    try {
      await execute(
        ffmpeg,
        [
          '-hide_banner',
          '-nostdin',
          '-v',
          'error',
          '-protocol_whitelist',
          'fd',
          '-format_whitelist',
          'mov,mp4,m4a,3gp,3g2,mj2,mp3,wav,matroska,webm,flac,ogg,aiff,aac',
          '-fd',
          '3',
          '-i',
          'fd:',
          '-map',
          '0:a:0',
          '-vn',
          '-ac',
          dual ? '2' : '1',
          '-ar',
          '16000',
          '-c:a',
          'pcm_s16le',
          '-t',
          '7202',
          '-f',
          'wav',
          wave,
        ],
        'No supported audio track found in this attachment.',
        fd,
      )
    } finally {
      closeSync(fd)
    }
    if (statSync(wave).size > 7201 * (dual ? 64000 : 32000))
      throw Error('Choose a recording of up to two hours.')
    await execute(
      engine,
      ['-m', model, '-f', wave, '-t', '4', '-l', language, '-oj', '-of', out, '-np'],
      'Whisper could not transcribe the audio on this Mac.',
    )
    const result = JSON.parse(readFileSync(out + '.json', 'utf8'))
    const labels = dual ? labelSources(wave, result.transcription) : []
    const segments: { time: string; text: string; label?: string }[] = result.transcription
      .map((s: any, i: number) => ({
        time: s.timestamps.from.slice(0, 8),
        label: labels[i],
        text: String(s.text).trim(),
      }))
      .filter((s: any) => s.text)
    if (!segments.length) throw Error('No speech detected.')
    const text = segments
      .map((s) => s.time + '  ' + (s.label ? '[' + s.label + '] ' : '') + s.text)
      .join('\n')
    return {
      file_id: file.id,
      language: result.result?.language ?? language,
      segments: segments.length,
      transcript: text,
    }
  } finally {
    clearTimeout(timer)
    active = undefined
    rmSync(dir, { recursive: true, force: true })
  }
}
