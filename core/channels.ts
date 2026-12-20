import { openSync, readSync, closeSync, fstatSync } from 'node:fs'
// Input comes exclusively from Folio's PCM conversion, 16 kHz, 16-bit stereo.
export function labelSources(file: string, segments: { offsets?: { from: number; to: number } }[]) {
  const fd = openSync(file, 'r')
  try {
    const header = Buffer.alloc(4096)
    const bytes = readSync(fd, header, 0, header.length, 0)
    if (
      header.toString('ascii', 0, 4) !== 'RIFF' ||
      header.readUInt16LE(22) !== 2 ||
      header.readUInt32LE(24) !== 16000 ||
      header.readUInt16LE(34) !== 16
    )
      return []
    let at = 12
    while (at + 8 <= bytes && header.toString('ascii', at, at + 4) !== 'data') {
      const length = header.readUInt32LE(at + 4)
      at += 8 + length + (length % 2)
    }
    if (at + 8 > bytes) return []
    at += 8
    const end = fstatSync(fd).size
    const buffer = Buffer.alloc(64000)
    return segments.map(({ offsets }) => {
      if (!offsets || !Number.isFinite(offsets.from) || !Number.isFinite(offsets.to) || offsets.from < 0)
        return ''
      let left = 0,
        right = 0,
        where = at + Math.floor(offsets.from * 16) * 4
      const until = Math.min(end, at + Math.floor(offsets.to * 16) * 4)
      while (where < until) {
        const got = readSync(fd, buffer, 0, Math.min(buffer.length, until - where), where)
        if (!got) break
        for (let i = 0; i + 3 < got; i += 4) {
          left += Math.abs(buffer.readInt16LE(i))
          right += Math.abs(buffer.readInt16LE(i + 2))
        }
        where += got
      }
      return left > right * 1.65
        ? 'Microphone'
        : right > left * 1.65
          ? 'Mac audio'
          : left + right
            ? 'Mixed'
            : ''
    })
  } finally {
    closeSync(fd)
  }
}
