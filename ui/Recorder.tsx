import { useEffect, useState, useRef } from 'react'
import { mixer } from './Mix'
import { Mic, Pause, Play, Square } from 'lucide-react'
import { block } from '../core/blocks'
import { today } from '../core/types'
import { Btn, Modal, FieldLabel, useApp, run, upload } from './common'

export function MeetingRecorder() {
  const [open, show] = useState(false)
  useEffect(() => {
    const launch = () => show(true)
    window.addEventListener('folio-record', launch)
    return () => window.removeEventListener('folio-record', launch)
  }, [])
  return open ? <Session close={() => show(false)} /> : null
}
function Session({ close }: { close: () => void }) {
  const { create, flush } = useApp()
  const [phase, set] = useState<
    'ready' | 'starting' | 'recording' | 'paused' | 'ending' | 'review' | 'saving'
  >('ready')
  const [source, choose] = useState('mic')
  const mix = useRef<ReturnType<typeof mixer> | null>(null)
  const [consent, agree] = useState(false),
    [error, fail] = useState(''),
    [discard, confirm] = useState(false)
  const [title, name] = useState(
    'Meeting ' + today() + ' ' + new Date().toTimeString().slice(0, 5).replace(':', '.'),
  )
  const active = useRef<MediaRecorder | null>(null),
    audio = useRef<Blob | null>(null),
    url = useRef(''),
    stored = useRef(''),
    alive = useRef(true)
  const [seconds, time] = useState(0)
  const quit = useRef(() => {})
  quit.current = () => {
    if (phase === 'ready') close()
    else if (phase === 'review') confirm(true)
    else fail('Stop and save the recording before closing.')
  }
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      mix.current?.stop()
      document.body.removeAttribute('data-recording')
      active.current?.stream.getTracks().forEach((t) => t.stop())
      if (url.current) URL.revokeObjectURL(url.current)
    }
  }, [])
  useEffect(() => {
    if (phase !== 'recording') return
    const start = Date.now(),
      offset = seconds
    const t = setInterval(() => {
      const elapsed = offset + Math.floor((Date.now() - start) / 1000)
      time(elapsed)
      if (elapsed >= 7190 && active.current?.state === 'recording') active.current.stop()
    }, 500)
    return () => clearInterval(t)
  }, [phase])
  const start = async () => {
    if (!consent || phase !== 'ready') return
    document.body.setAttribute('data-recording', 'true')
    set('starting')
    fail('')
    let stream: MediaStream | undefined
    try {
      await flush()
      if (source !== 'mac') {
        await run('requestMicrophone', { consent })
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
        await run('releaseMicrophone')
      }
      if (source !== 'mic') {
        mix.current = mixer(stream, fail)
        stream = await mix.current.start()
      }
      if (!stream) throw Error('Choose an audio source.')
      if (!alive.current) throw Error('Recording cancelled')
      const recorder = new MediaRecorder(stream, {
        mimeType: 'audio/webm;codecs=opus',
        audioBitsPerSecond: 64000,
      })
      active.current = recorder
      const parts: Blob[] = []
      recorder.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data)
      }
      recorder.onerror = () => fail('Recording interrupted. Check the audio before saving.')
      recorder.onstop = () => {
        mix.current?.stop()
        recorder.stream.getTracks().forEach((t) => t.stop())
        if (!alive.current) return
        if (!parts.length) {
          set('ready')
          time(0)
          document.body.removeAttribute('data-recording')
          fail('No sound file received. Check your microphone.')
          return
        }
        audio.current = new Blob(parts, { type: 'audio/webm' })
        url.current = URL.createObjectURL(audio.current)
        set('review')
      }
      recorder.start(1000)
      set('recording')
    } catch (e) {
      mix.current?.stop()
      stream?.getTracks().forEach((t) => t.stop())
      document.body.removeAttribute('data-recording')
      set('ready')
      fail((e as Error).message)
    } finally {
      await run('releaseMicrophone')
    }
  }
  const save = async () => {
    if (!audio.current || phase !== 'review') return
    set('saving')
    fail('')
    try {
      const label = title.trim() || 'Meeting ' + today()
      const filename =
        label.replace(/[\\/:*?"<>|]/g, '-').slice(0, 100) + (source === 'both' ? '.channels.weba' : '.weba')
      if (!stored.current)
        stored.current = await upload(new File([audio.current], filename, { type: 'audio/webm' }))
      await create({
        kind: 'meeting',
        icon: '🎙️',
        title: label,
        props: { Date: today(), Participants: [] },
        blocks: [block('audio', undefined, { url: stored.current, name: filename })],
      })
      close()
      window.dispatchEvent(new CustomEvent('folio-preview', { detail: stored.current }))
    } catch (e) {
      set('review')
      fail((e as Error).message)
    }
  }
  return (
    <Modal
      title="Record meeting"
      close={() => quit.current()}
      footer={
        <>
          {phase === 'ready' ? (
            <>
              <Btn onClick={close}>Cancel</Btn>
              <Btn icon={Mic} className="primary" disabled={!consent} onClick={start}>
                Start recording
              </Btn>
            </>
          ) : phase === 'review' ? (
            discard ? (
              <>
                <Btn onClick={() => confirm(false)}>Keep recording</Btn>
                <Btn className="danger" onClick={close}>
                  Confirm discard
                </Btn>
              </>
            ) : (
              <>
                <Btn onClick={() => confirm(true)}>Discard</Btn>
                <Btn className="primary" onClick={save}>
                  Save recording
                </Btn>
              </>
            )
          ) : phase === 'recording' || phase === 'paused' ? (
            <>
              <Btn
                icon={phase === 'paused' ? Play : Pause}
                onClick={() => {
                  if (phase === 'paused') {
                    mix.current?.pause(false)
                    active.current?.stream.getAudioTracks().forEach((t) => (t.enabled = true))
                    active.current?.resume()
                    set('recording')
                  } else {
                    active.current?.pause()
                    active.current?.stream.getAudioTracks().forEach((t) => (t.enabled = false))
                    mix.current?.pause(true)
                    set('paused')
                  }
                }}
              >
                {phase === 'paused' ? 'Resume' : 'Pause'}
              </Btn>
              <Btn
                className="primary"
                icon={Square}
                onClick={() => {
                  set('ending')
                  active.current?.stop()
                }}
              >
                Stop recording
              </Btn>
            </>
          ) : (
            <span>
              {phase === 'starting'
                ? 'Waiting for microphone…'
                : phase === 'ending'
                  ? 'Finishing…'
                  : 'Saving…'}
            </span>
          )}
        </>
      }
    >
      <FieldLabel label="Meeting title">
        <input value={title} disabled={phase === 'saving'} onChange={(e) => name(e.target.value)} />
      </FieldLabel>
      {phase === 'ready' ? (
        <>
          <p>
            Audio stays in memory until you save it to this workspace. Recording stops just before two hours.
          </p>
          <FieldLabel label="Audio source">
            <select
              aria-label="Audio source"
              value={source}
              onChange={(e) => {
                choose(e.target.value)
                agree(false)
              }}
            >
              <option value="mic">Microphone only</option>
              <option value="mac">Mac audio only</option>
              <option value="both">Microphone and Mac audio</option>
            </select>
          </FieldLabel>
          {source !== 'mic' && (
            <p>
              Includes all audio playing on this Mac, including other apps and alerts. Use headphones and
              silence other apps. Requires the installed app and macOS 14.2 or later. No video is captured.
            </p>
          )}
          <label>
            <input type="checkbox" checked={consent} onChange={(e) => agree(e.target.checked)} /> Everyone has
            agreed to be recorded.
          </label>
        </>
      ) : url.current ? (
        <>
          <p>Listen before saving. The note will open with its audio attached.</p>
          <audio aria-label="Review audio" controls style={{ width: '100%' }} src={url.current} />
        </>
      ) : (
        <h2>
          {phase === 'paused' ? 'Paused' : phase === 'recording' ? 'Recording' : 'Microphone'} ·{' '}
          {new Date(seconds * 1000).toISOString().slice(11, 19)}
        </h2>
      )}
      {discard && <p>Discard this unsaved recording permanently?</p>}
      {error && <p className="danger">{error}</p>}
    </Modal>
  )
}
