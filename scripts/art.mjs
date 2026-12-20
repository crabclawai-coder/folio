import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { feature } from 'topojson-client'
import { Resvg } from '@resvg/resvg-js'
let seed = 4917
const rand = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
const n = (v) => Number(v.toFixed(1))
const rep = (count, fn) => Array.from({ length: count }, (_, i) => fn(i)).join('')
const svg = (body, w = 1000, h = 320) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice">${body}</svg>`
const path = (d, fill, s = '') => `<path d="${d}" fill="${fill}" ${s}/>`
const rect = (x, y, w, h, c, m = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" ${m}/>`
const circle = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`
const stroke = (d, c, w = 1, m = '') =>
  path(d, 'none', `stroke="${c}" stroke-width="${w}" stroke-linecap="round" ${m}`)
const birds = (x, y, s = 1, count = 5, col = '#2c4c51') =>
  rep(count, (i) => {
    const a = n(x + rand() * 105 * s),
      b = n(y + rand() * 29 * s),
      u = n((0.4 + rand() * 0.6) * s)
    return `<g transform="translate(${a} ${b}) scale(${u}) rotate(${n(rand() * 25 - 16)})">${path('M-11 -3 Q-3 -3 0 1 Q4 -4 12 -4 Q4 -2 0 4 Q-4 -1 -11 -3', col)}</g>`
  })
const clouds = (y, c) =>
  rep(6, (i) => {
    const x = n(rand() * 1010 - 100),
      b = n(y + rand() * 78),
      s = n(0.5 + rand() * 0.9)
    return `<g transform="translate(${x} ${b}) scale(${s})" opacity=".64">${path('M0 0 Q14 -3 31 -2 Q49 -10 60 -7 Q71 -14 88 -8 Q108 -12 119 -4 L170 0Z', c)}</g>`
  })
const light = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">
<path d="M-26 1L-16 -108H16L25 1Z" fill="#fff9e7"/><path d="M5 -108H16L25 1H9Z" fill="#c4cabe"/>
<path d="M-19 -77H19L21 -56H-21Z" fill="#c9583b"/><path d="M6 -77H19L21 -56H7Z" fill="#a34534"/>
<path d="M-20 -109H20V-105H-20Z M-15 -127H15V-109H-15Z M-19 -128L0 -141L19 -128Z" fill="#233f43"/>
<path stroke="#233f43" stroke-width="2" d="M0 -139V-149M-19 -108V-117H19V-108" fill="none"/>
<path d="M-10 -124H-3V-112H-10ZM0 -124H9V-112H0Z" fill="#ffd682"/><path d="M-10 -21Q-5 -28 0 -21V0H-10Z M-8 -45H-3V-36H-8ZM-8 -92H-3V-84H-8Z" fill="#284147"/>
<path d="M14 1V-20H62V1Z" fill="#fae6cb"/><path d="M10 -20L20 -33H54L66 -20Z" fill="#b95436"/><path d="M30 -13H38V1H30ZM47 -13H54V-7H47Z" fill="#244045"/></g>`
const boat = (x, y, s = 1) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-14 0H16L10 5H-9Z" fill="#354950"/><path d="M0 -37V-3H-13ZM3 -29L15 -3H3Z" fill="#fff9e3"/><path d="M0 -37V0" stroke="#35565b"/></g>`
const texture = () =>
  `<defs><filter id="grain" x="0%" y="0%" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".72" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter></defs><rect width="100%" height="100%" opacity=".13" filter="url(#grain)" style="mix-blend-mode:multiply"/>`
const sea = (y, c, a, w = 1000) =>
  rect(0, y, w, 340, c) +
  rep(158, () => {
    const x = n(rand() * w),
      b = n(y + rand() * 190)
    return path(
      `M${x} ${b}l${n(7 + rand() * 50)} -1l${n(-rand() * 24)} 2Z`,
      a,
      `opacity="${n(rand() * 0.65)}"`,
    )
  })
function coast() {
  return (
    rect(0, 0, 1000, 320, '#f1ead7') +
    path('M0 0H1000V158Q809 166 597 142Q330 108 0 174Z', '#d1e4e2') +
    circle(629, 112, 57, '#ed9965') +
    clouds(30, '#fff9e9') +
    path('M0 98L70 125L150 128L206 145L270 147L315 161L430 165L465 173H0Z', '#92bab7') +
    path('M1000 64L904 120L827 119L775 133L718 141L684 162H1000Z', '#91b4b2') +
    sea(165, '#80b6bd', '#ffffed') +
    path('M0 149L86 154L125 181L196 185L261 196L296 215L81 218L0 211Z', '#477d81') +
    path('M0 178L67 200L103 214L180 229L201 245L0 248Z', '#2c626c') +
    path(
      'M1000 184L961 204L905 209L872 221L816 230L775 237L741 259L695 277L580 274L548 285L698 303L1000 279Z',
      '#eee0ba',
    ) +
    light(835, 166, 0.83) +
    path(
      'M1000 93L950 110L927 133L890 145L865 157L813 157L791 162L742 171L724 188L680 194L667 203L610 215L603 228L682 230L728 220L764 217L838 209L850 194L948 192L1000 184Z',
      '#567e6f',
    ) +
    path(
      'M603 228L624 211L668 203L687 183L718 179L728 188L757 187L787 174L826 174L859 169L891 150L943 134L993 93L1000 92V186L942 195L865 198L838 212L741 223L679 235Z',
      '#376263',
    ) +
    path(
      'M682 234L735 210L769 207L794 184L829 177L823 192L852 187L830 205L805 218Z M885 191L917 166L959 159L1000 147V186Z',
      '#223e46',
    ) +
    path(
      'M643 224L711 189L691 210L799 173L750 197Z M746 216L823 177L796 204Z M870 180L973 121L926 166Z',
      '#bb9b71',
    ) +
    path(
      'M1000 174L963 184L922 216L897 220L874 234L811 243L771 260L738 286L681 298L631 320H1000Z',
      '#254c4e',
    ) +
    path('M1000 196Q938 230 877 240L832 263L809 265L786 286L711 312L685 320H1000Z', '#779163') +
    path('M1000 236L927 251L865 283L819 320H1000Z', '#b8b980') +
    path('M0 223L33 233L98 267L131 272L146 299L245 320H0Z', '#214b51') +
    boat(511, 202, 0.9) +
    boat(386, 187, 0.55) +
    birds(695, 54, 0.75, 5) +
    birds(298, 95, 1.1, 4) +
    rep(75, () => {
      let x = rand() * 180 + 820,
        y = rand() * 90 + 292 - (x - 820) * 0.43
      return stroke(
        'M' + n(x) + ' ' + n(y) + 'l' + n(rand() * 14 - 5) + ' -' + n(rand() * 24 + 4),
        '#35584c',
        n(0.7 + rand() * 2),
      )
    }) +
    rep(60, () => {
      let x = rand() * 157 + 846,
        y = rand() * 80 + 294 - (x - 846) * 0.4
      return circle(n(x), n(y), n(rand() * 3 + 0.5), rand() > 0.6 ? '#f1df92' : '#c66540')
    }) +
    texture()
  )
}
const themes = {
  summit: ['#d6dfed', '#f5ad87', '#f9f7ed', '#8d9fb9', '#536c90', '#293f61', '#193147'],
  dunes: ['#fae3c9', '#e67848', '#fff2d9', '#d79a68', '#be6d45', '#8a4e39', '#573b37'],
  forest: ['#ceded6', '#f5d890', '#e7ede0', '#8cafa0', '#5c8578', '#315c54', '#1e433f'],
  lunar: ['#272f51', '#f3d9c1', '#62698a', '#686388', '#554467', '#393357', '#212541'],
  studio: ['#f5d9d7', '#d0736c', '#ffe8df', '#bd8b9b', '#aa6a7f', '#7e526b', '#54354b'],
  waves: ['#d7eaef', '#fff0cf', '#ecf4eb', '#a0cdd2', '#5fa4ba', '#377d96', '#215371'],
  orchard: ['#ece3bc', '#e89048', '#f7efd1', '#b0b67e', '#8a9b59', '#547049', '#284f42'],
  city: ['#ecd8c9', '#e48563', '#fbf4df', '#aba1a2', '#887d8d', '#606277', '#353f5a'],
  alpine: ['#d3dfdf', '#f3bf80', '#f2eee6', '#87adac', '#65868a', '#3c6166', '#203e45'],
}
function landscape(name, p) {
  const sun = n(310 + rand() * 365)
  let out = rect(0, 0, 1000, 320, p[0]) + circle(sun, 123, 65, p[1]) + clouds(22, p[2])
  if (name === 'lunar')
    out += rep(80, () => circle(n(rand() * 1000), n(rand() * 130), n(rand() * 1.6), '#fff4c8'))
  for (let i = 0; i < 4; i++) {
    const c = p[i + 3],
      height = 135 + i * 45
    const hill = (x) =>
      n(
        height +
          Math.sin(x * 0.009 + i * 1.6) * 27 +
          Math.cos(x * 0.014 - i) * 13 +
          Math.sin(x * 0.02 + i) * 15,
      )
    if (['summit', 'alpine'].includes(name) && i < 2) {
      for (let j = -1; j < 6; j++) {
        const x = j * 232 + n(rand() * 100),
          y = n(rand() * 72) + 40 + i * 55
        out += path(
          `M${x - 290} 320L${x - 83} ${y + 62}L${x - 49} ${y + 50}L${x} ${y}L${x + 52} ${y + 62}L${x + 81} ${y + 68}L${x + 288} 320Z`,
          c,
        )
        out += path(
          `M${x - 83} ${y + 62}L${x - 49} ${y + 50}L${x} ${y}L${x + 52} ${y + 62}L${x + 15} ${y + 38}L${x + 23} ${y + 69}L${x - 4} ${y + 37}L${x - 47} ${y + 72}L${x - 40} ${y + 49}Z`,
          p[2],
        )
        out += path(
          `M${x} ${y}L${x + 52} ${y + 62}L${x + 81} ${y + 68}L${x + 240} 287L${x + 56} ${y + 121}L${x + 32} ${y + 59}Z`,
          p[i + 4],
          'opacity=".54"',
        )
      }
    } else if (name === 'city') {
      out += rep(40, (j) => {
        const x = j * 26,
          y = n(hill(x) - rand() * 64),
          w = n(rand() * 45 + 15)
        return (
          rect(x, y, w, 320, c) +
          rep(10, (k) =>
            rect(x + 4 + (k % 2) * 10, y + 7 + Math.floor(k / 2) * 12, 4, 6, p[2], 'opacity=".45"'),
          )
        )
      })
    } else {
      out += path(
        'M-20 340 ' +
          rep(105, (j) => {
            const x = j * 10 - 20
            return 'L' + x + ' ' + hill(x)
          }) +
          ' V340Z',
        c,
      )
      if (['forest', 'alpine', 'summit', 'orchard'].includes(name))
        out += rep(190, (j) => {
          const x = n(j * 5.5 + rand() * 7),
            y = hill(x) + 6,
            h = n(rand() * 13 * (i + 1) + 8),
            w = n(h * 0.23)
          return name === 'orchard' ? circle(x, y, w * 2, c) : path(`M${x - w} ${y}l${w} -${h}l${w} ${h}Z`, c)
        })
      if (name === 'waves' || name === 'dunes')
        out += rep(5, (k) =>
          stroke(
            'M0 ' +
              n(hill(0) + k * 5 + 3) +
              rep(100, (j) => 'L' + (j + 1) * 10 + ' ' + n(hill((j + 1) * 10) + k * 5 + 3)),
            p[2],
            1.2,
            'opacity=".42"',
          ),
        )
    }
  }
  return out + birds(460, 58, 1.2, 5, p[6]) + texture()
}
export function assets() {
  const dir = 'dist/assets'
  mkdirSync(dir, { recursive: true })
  const logo = readFileSync('assets/logo.svg', 'utf8')
  writeFileSync(dir + '/logo.svg', logo)
  writeFileSync(dir + '/coast.svg', svg(coast()))
  for (const [key, p] of Object.entries(themes))
    writeFileSync(dir + '/' + key + '.svg', svg(landscape(key, p)))
  const topo = JSON.parse(readFileSync('node_modules/world-atlas/land-110m.json', 'utf8'))
  const polygons = feature(topo, topo.objects.land).features.flatMap((f) =>
    f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates],
  )
  const land = polygons
    .map((poly) =>
      poly
        .map((ring) => 'M' + ring.map(([x, y]) => n((x + 180) * 3) + ' ' + n((90 - y) * 3)).join('L') + 'Z')
        .join(''),
    )
    .join('')
  writeFileSync(
    dir + '/world.svg',
    svg(rect(0, 0, 1080, 540, '#dae8ed') + path(land, '#9cb8a3', 'fill-rule="evenodd"'), 1080, 540),
  )
  mkdirSync('build/Folio.iconset', { recursive: true })
  for (const size of [16, 32, 128, 256, 512])
    for (const scale of [1, 2]) {
      const px = size * scale
      const icon = logo.replace('viewBox="0 0 128 128"', 'viewBox="-9 -9 146 146"')
      writeFileSync(
        'build/Folio.iconset/icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png',
        new Resvg(icon, { fitTo: { mode: 'width', value: px } }).render().asPng(),
      )
    }
}
