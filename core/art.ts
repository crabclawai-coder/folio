import paths from '../assets/symbols.json'
import emoji from '../assets/emoji.json'
export const scenes = [
  'coast',
  'summit',
  'dunes',
  'forest',
  'lunar',
  'studio',
  'waves',
  'orchard',
  'city',
  'alpine',
]
export const tints = {
  grey: '#747b7d',
  brown: '#96785e',
  orange: '#df8532',
  yellow: '#ca9b1b',
  green: '#45965b',
  teal: '#258f81',
  blue: '#3f89cf',
  purple: '#966dd4',
  pink: '#d45f9d',
  red: '#d85353',
}
export type Tint = keyof typeof tints
export const isTint = (t: string): t is Tint => Object.hasOwn(tints, t)
export type Focus = { x: number; y: number }
export const centre: Focus = { x: 50, y: 42 }
export function checkFocus(pos: Focus) {
  if (!pos || ![pos.x, pos.y].every((a) => Number.isFinite(a) && a >= 0 && a <= 100))
    throw Error('Cover position must be between 0 and 100 per cent on each axis.')
  return { x: Math.round(pos.x), y: Math.round(pos.y) }
}
export function coverPosition(pos?: Focus) {
  const { x, y } = pos ? checkFocus(pos) : centre
  return x + '% ' + y + '%'
}
export const symbolNames = Object.keys(paths)
export function symbolUri(input?: string) {
  if (typeof input !== 'string' || !input.startsWith('symbol:')) return
  const [, raw, colour] = input.trim().toLowerCase().split(':')
  const name = raw.replaceAll('_', '-').replaceAll(' ', '-')
  if (!Object.hasOwn(paths, name)) return
  const tint = isTint(colour) ? colour : 'grey'
  const body = paths[name as keyof typeof paths]
  return (
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="' +
        tints[tint] +
        '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
        body +
        '</svg>',
    )
  )
}
const popular =
  '📄 📝 📚 📌 📋 📍 📅 📊 🗓️ 📁 🗂️ 🗒️ 💡 ✅ ⭐ 🎯 🚀 🔥 🧭 💬 🏠 🧪 📈 💾 💻 ⚙️ 🔧 🛠️ 🧰 🎮 🎧 🎬 🎨 🎵 🤖 🧠 👋 🐺 🐋 🦊 🦋 🐝 🌊 ⛰️ 🏔️ 🌳 🌱 🌞 🌙 🪐 🌍 🌈 🍊 🍃 🏆 🎟️ 🧩 🔔 ⏱️ 🛟 ⚓ 🏝️ 🐚 📖 🔒 🗃️ 🔍 💳 💼 📎 💫 🛤️ 🚲 🛸 ☕ 🥇 🎁 🪴 🍄 🥑'.split(
    ' ',
  )
const alt: Record<string, string> = {
  '💡': 'idea bulb',
  '📝': 'writing notes journal',
  '💻': 'laptop pc coding',
  '📚': 'library reading',
  '📋': 'task todo list project',
  '✅': 'tick task completed check',
  '🧭': 'navigation',
  '🧠': 'mind thinking',
  '🤖': 'ai bot',
  '☕': 'coffee tea',
  '⚙️': 'settings',
  '🏠': 'home',
  '💷': 'money gbp pound',
  '📅': 'event date',
  '🛠️': 'tool kit',
  '🔍': 'search find',
  '🔎': 'search find',
  '📌': 'pin',
  '📊': 'statistics results data',
  '📈': 'stocks finance market',
  '💬': 'chat talk',
  '🔔': 'alerts notifications reminder',
  '💰': 'finance budget',
  '🗂️': 'folders archive',
}
const strip = (s: string) => s.replaceAll('\ufe0f', '')
const all = Object.entries(emoji)
const popularRanks = new Map(popular.map((s, i) => [strip(s), i]))
const preferred =
  'file-text notebook book-open house calendar-days clipboard-list list-checks folder-open briefcase building-2 lightbulb bot messages-square star goal palette coffee chart-no-axes-combined circle-check clock camera code wrench map-pin bookmark flag globe key mail image banknote pen-tool heart music project monitor database'.split(
    ' ',
  )
const orderedSymbols = [...new Set([...preferred.filter((k) => Object.hasOwn(paths, k)), ...symbolNames])]
export type ArtItem = { value: string; label: string }
const emojiItems = all
  .sort(([a], [b]) => (popularRanks.get(strip(a)) ?? 999) - (popularRanks.get(strip(b)) ?? 999))
  .map(([value, label]) => ({ value, label, extra: alt[value] ?? '' }))
export function pageArt(kind: 'symbol' | 'emoji' | 'cover', query: string, tint: Tint = 'grey'): ArtItem[] {
  const words = query.toLowerCase().trim().replaceAll('-', ' ').split(/\s+/).filter(Boolean)
  const matches = (s: string) => words.every((w) => s.includes(w))
  if (kind === 'emoji')
    return emojiItems.filter(({ value, label, extra }) =>
      matches(value + ' ' + label.replaceAll('-', ' ') + ' ' + extra),
    )
  if (kind === 'cover') return scenes.filter(matches).map((label) => ({ value: label, label }))
  return orderedSymbols
    .filter((key) => matches(key.replaceAll('-', ' ')))
    .map((key) => ({ value: 'symbol:' + key + ':' + tint, label: key.replaceAll('-', ' ') }))
}
