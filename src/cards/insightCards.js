// 🔎 Cartes d’analyse : duel entre deux joueurs, records du groupe, portrait du groupe.
// Les cartes reçoivent des données déjà mises en forme (textes, valeurs) par les commandes (voir commands/insights.js).
import { displaySegments, fitSegments, textW, EMOJI_W } from './names.js'
import { txt, toJpeg, nameSvg } from './draw.js'
import { W, MUTED, GOLD, HEADER_BOTTOM, svgPage, emojiImg, panel, header, wrap, fitSize } from './kit.js'

const GREEN = '#3ddc84'
const BLUE = '#7fb2ff'
const PINK = '#ff7fb2'

const person = (p) => ({ name: p.name || '', num: String(p.jid).split('@')[0].split(':')[0] })
const segsWidth = (segs, size) => segs.reduce((a, s) => a + (s.type === 'emoji' ? size * EMOJI_W : textW(s.value, size)), 0)
// Nom centré sur cx
const centered = (p, cx, y, size, maxW, fill = '#ffffff') => {
  const segs = fitSegments(displaySegments(person(p), false), size, maxW)
  return nameSvg(segs, cx - segsWidth(segs, size) / 2, y, size, fill)
}
const left = (p, x, y, size, maxW, fill = '#ffffff') => nameSvg(fitSegments(displaySegments(person(p), false), size, maxW), x, y, size, fill)

// ───────── Duel ─────────
// a, b : { name, jid, level, prestige, style: { emoji, label } | null }
// rows : [{ label, a, b, better: 'a' | 'b' | null }] (valeurs déjà formatées)
// together : lignes de texte du face-à-face • compat : phrase de compatibilité des styles (ou null) • subtitle : période
export const versusCard = ({ a, b, rows, together = [], compat = null, subtitle = '' }) => {
  let body = header({ icon: emojiImg('⚔️', 50, 34, 104), title: 'DUEL', subtitle, color: PINK })
  let y = HEADER_BOTTOM + 30

  // Les deux joueurs
  for (const [p, cx, color] of [[a, 230, BLUE], [b, 670, GOLD]]) {
    body += panel(cx - 200, y, 400, 150, { fill: color, opacity: 0.11, stroke: color, rx: 20 })
    body += centered(p, cx, y + 54, 36, 360)
    body += txt(cx, y + 94, 26, color, `Niveau ${p.level}${p.prestige ? ` ★${p.prestige > 1 ? p.prestige : ''}` : ''}`, { bold: true })
    if (p.style) {
      body += emojiImg(p.style.emoji, cx - 190, y + 104, 36)
      body += txt(cx - 146, y + 133, fitSize(p.style.label, 25, 330, { min: 20 }), MUTED, p.style.label, { anchor: 'start' })
    }
  }
  body += txt(450, y + 92, 44, PINK, 'VS', { bold: true })
  y += 150 + 26

  // Comparatif : la meilleure valeur de chaque ligne est surlignée
  for (const r of rows) {
    body += panel(48, y, 804, 66, { opacity: 0.04, rx: 16 })
    if (r.better === 'a') body += panel(56, y + 6, 250, 54, { fill: GREEN, opacity: 0.22, stroke: GREEN, rx: 14 })
    if (r.better === 'b') body += panel(594, y + 6, 250, 54, { fill: GREEN, opacity: 0.22, stroke: GREEN, rx: 14 })
    body += txt(181, y + 46, 36, '#ffffff', r.a, { bold: true })
    body += txt(450, y + 42, fitSize(r.label, 24, 250, { min: 20 }), MUTED, r.label)
    body += txt(719, y + 46, 36, '#ffffff', r.b, { bold: true })
    y += 66 + 10
  }
  y += 14

  // Face-à-face
  if (together.length) {
    body += txt(56, y + 8, 30, GOLD, 'FACE À FACE', { bold: true, anchor: 'start' })
    y += 32
    for (const line of together) for (const l of wrap(line, 26, 800)) {
      body += txt(56, y + 28, 26, '#ffffff', l, { anchor: 'start' })
      y += 40
    }
    y += 12
  }

  // Compatibilité des styles
  if (compat) {
    const lines = wrap(compat, 26, 740)
    const h = 36 + lines.length * 38
    body += panel(48, y, 804, h, { fill: PINK, opacity: 0.1, stroke: PINK, rx: 20 })
    lines.forEach((l, i) => (body += txt(450, y + 54 + i * 38, 26, '#ffffff', l)))
    y += h + 20
  }

  const H = y + 40
  return toJpeg(svgPage(H, PINK, body))
}

// ───────── Records ─────────
// records : [{ icon, title, holder: { name, jid } | null, value, detail }] • hall : [{ name, jid, prestige, date }]
export const recordsCard = ({ records, hall = [], subtitle = '' }) => {
  let body = header({ icon: emojiImg('🏛️', 50, 34, 104), title: 'PANTHÉON', subtitle, color: GOLD })
  let y = HEADER_BOTTOM + 28

  for (const r of records) {
    body += panel(48, y, 804, 116, { fill: GOLD, opacity: r.holder ? 0.09 : 0.04, stroke: r.holder ? GOLD : null, rx: 20 })
    body += emojiImg(r.icon, 70, y + 26, 64)
    body += txt(156, y + 38, 24, MUTED, r.title, { anchor: 'start' })
    if (r.holder) {
      body += left(r.holder, 156, y + 80, 34, 470)
      body += txt(828, y + 62, fitSize(r.value, 44, 220, { bold: true, min: 28 }), GOLD, r.value, { bold: true, anchor: 'end' })
      if (r.detail) body += txt(828, y + 98, 22, MUTED, r.detail, { anchor: 'end' })
    } else if (r.plain) {
      // record d’une partie (sans détenteur) : la valeur s’affiche à la place du nom
      body += txt(156, y + 80, fitSize(r.plain, 34, 660, { bold: true, min: 24 }), '#ffffff', r.plain, { bold: true, anchor: 'start' })
      if (r.detail) body += txt(828, y + 98, 22, MUTED, r.detail, { anchor: 'end' })
    } else body += txt(156, y + 82, 28, MUTED, 'Pas encore de record', { anchor: 'start' })
    y += 116 + 14
  }

  y += 14
  body += txt(56, y + 8, 30, GOLD, 'HALL DES PRESTIGES', { bold: true, anchor: 'start' })
  y += 34
  if (!hall.length) {
    body += txt(56, y + 30, 26, MUTED, 'Personne n’a encore passé prestige.', { anchor: 'start' })
    y += 56
  }
  for (const h of hall) {
    body += panel(48, y, 804, 62, { opacity: 0.05, rx: 16 })
    body += emojiImg('⭐', 62, y + 9, 44)
    body += left(h, 118, y + 42, 30, 440)
    body += txt(828, y + 42, 25, MUTED, `prestige ${h.prestige} • ${h.date}`, { anchor: 'end' })
    y += 62 + 10
  }

  const H = y + 40
  return toJpeg(svgPage(H, GOLD, body))
}

// ───────── Portrait du groupe ─────────
// tiles : [{ value, label, color }] (3) • rows : [{ icon, label, value }] • trend : { title, lines: [string] } | null
export const groupCard = ({ title = 'LE GROUPE', subtitle = '', tiles, rows, trend = null }) => {
  let body = header({ icon: emojiImg('🐺', 50, 34, 104), title, subtitle, color: BLUE })
  let y = HEADER_BOTTOM + 30

  const tw = 252
  tiles.forEach((t, i) => {
    const x = 48 + i * (tw + 24)
    body += panel(x, y, tw, 150, { fill: t.color, opacity: 0.13, stroke: t.color, rx: 20 })
    body += txt(x + tw / 2, y + 84, fitSize(String(t.value), 62, tw - 30, { bold: true, min: 34 }), t.color, String(t.value), { bold: true })
    body += txt(x + tw / 2, y + 128, 25, MUTED, t.label)
  })
  y += 150 + 30

  for (const r of rows) {
    body += panel(48, y, 804, 92, { opacity: 0.06, rx: 18 })
    body += emojiImg(r.icon, 66, y + 22, 48)
    body += txt(132, y + 38, 24, MUTED, r.label, { anchor: 'start' })
    body += txt(132, y + 74, fitSize(r.value, 34, 690, { bold: true, min: 24 }), '#ffffff', r.value, { bold: true, anchor: 'start' })
    y += 92 + 14
  }

  if (trend) {
    y += 12
    const lines = trend.lines
    const h = 64 + lines.length * 40
    body += panel(48, y, 804, h, { fill: GOLD, opacity: 0.1, stroke: GOLD, rx: 20 })
    body += txt(72, y + 42, 28, GOLD, trend.title, { bold: true, anchor: 'start' })
    lines.forEach((l, i) => (body += txt(72, y + 84 + i * 40, 27, '#ffffff', l, { anchor: 'start' })))
    y += h + 20
  }

  const H = y + 40
  return toJpeg(svgPage(H, BLUE, body))
}

