import { run } from './common'

// Mono sources occupy separate channels so the transcript can distinguish them.
export function mixer(mic: MediaStream | undefined, report: (s: string) => void) {
  const ctx = new AudioContext()
  const destination = ctx.createMediaStreamDestination()
  const merger = ctx.createChannelMerger(2)
  merger.connect(destination)
  if (mic) ctx.createMediaStreamSource(mic).connect(merger, 0, 0)
  let rate = 0,
    tail = 0,
    stopped = false,
    paused = false,
    heard = false
  let timer: number | undefined
  const off = window.folio.receive((name, payload) => {
    if (name === 'audioStopped') {
      report(payload || 'Mac audio stopped.')
      return
    }
    if (name !== 'macSamples' || !payload || !rate || stopped || paused) return
    const binary = atob(payload),
      raw = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) raw[i] = binary.charCodeAt(i)
    const samples = new Float32Array(raw.buffer)
    if (!heard && samples.some((n) => Math.abs(n) > 0.0002)) {
      heard = true
      report('')
    }
    const buf = ctx.createBuffer(1, samples.length, rate)
    buf.copyToChannel(samples, 0)
    const source = ctx.createBufferSource()
    source.buffer = buf
    source.connect(merger, 0, 1)
    if (!mic) source.connect(merger, 0, 0)
    if (tail < ctx.currentTime || tail > ctx.currentTime + 0.42) tail = ctx.currentTime + 0.08
    source.start(tail)
    tail += buf.duration
  })
  return {
    async start() {
      await ctx.resume()
      rate = await run('startMacAudio', { consent: true })
      if (stopped) throw Error('Recording closed.')
      timer = window.setTimeout(() => {
        if (!heard) report('No Mac audio detected yet. Check playback and macOS recording permission.')
      }, 12000)
      return destination.stream
    },
    pause(value: boolean) {
      paused = value
      if (mic) for (const track of mic.getAudioTracks()) track.enabled = !value
      void run('pauseMacAudio', { paused: value })
    },
    stop() {
      if (stopped) return
      stopped = true
      off()
      window.clearTimeout(timer)
      mic?.getTracks().forEach((t) => t.stop())
      destination.stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
      void run('stopMacAudio')
    },
  }
}
