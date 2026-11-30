// 📈 Carte de statistiques d’un joueur (commande « /loup stats »)
import { P } from '../config.js'
import { ROLES, ROLE_ORDER } from '../game/roles.js'
import { displaySegments, fitSegments, textW } from './names.js'
import { txt, toJpeg, nameSvg } from './draw.js'
import { W, MUTED, GOLD, HEADER_BOTTOM, svgPage, emojiImg, roleImg, panel, divider, pill, fitSize } from './kit.js'

const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0)
const GREEN = '#3ddc84'
const BLUE = '#7fb2ff'

// Grosse tuile « valeur + libellé »
const tile = (x, y, w, h, value, label, color) =>
  panel(x, y, w, h, { fill: color, opacity: 0.13, stroke: color, rx: 20 }) + txt(x + w / 2, y + h * 0.56, 62, color, `${value}`, { bold: true }) + txt(x + w / 2, y + h - 22, 25, MUTED, label)

// Tuile « icône + libellé + valeur »
const mini = (x, y, w, icon, label, value) =>
  panel(x, y, w, 92, { opacity: 0.06, rx: 18 }) + emojiImg(icon, x + 18, y + 22, 48) + txt(x + 82, y + 38, 24, MUTED, label, { anchor: 'start' }) + txt(x + 82, y + 76, 36, '#ffffff', `${value}`, { bold: true, anchor: 'start' })

// Bandeau « NIVEAU n » : barre d’XP, étoile(s) de prestige, XP de la semaine (xpWeek null = pas de ligne)
const levelBand = (y, lv, prestige, xpWeek) => {
  const h = xpWeek == null ? 112 : 146
  const title = `NIVEAU ${lv.level}`
  const tw = textW(title, 36) * 1.12
  let svg = panel(48, y, 804, h, { fill: GOLD, opacity: 0.1, stroke: GOLD, rx: 20 })
  svg += txt(72, y + 50, 36, GOLD, title, { bold: true, anchor: 'start' })
  if (prestige > 0) {
    svg += emojiImg('⭐', 72 + tw + 16, y + 14, 44)
    if (prestige > 1) svg += txt(72 + tw + 66, y + 50, 30, GOLD, `×${prestige}`, { bold: true, anchor: 'start' })
  }
  svg += txt(828, y + 48, 26, MUTED, `${lv.into} / ${lv.need} XP`, { anchor: 'end' })
  svg += panel(72, y + 70, 756, 22, { opacity: 0.1, rx: 11 })
  if (lv.into > 0) svg += panel(72, y + 70, Math.max(22, (756 * lv.into) / lv.need), 22, { fill: GOLD, opacity: 1, rx: 11 })
  if (xpWeek != null) svg += txt(72, y + 128, 26, MUTED, `+${xpWeek} XP gagnée${xpWeek > 1 ? 's' : ''} cette semaine`, { anchor: 'start' })
  return { svg, h }
}

// Raccourcit avec « … » pour tenir dans maxW
const clip = (text, size, maxW) => {
  if (textW(text, size) <= maxW) return text
  let t = text
  while (t.length > 1 && textW(`${t}…`, size) > maxW) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

// Bandeau d’identité : surnom (style de jeu) avec sa justification chiffrée, titres gagnés, prochain titre.
// identity : { style: { emoji, label, reason } | null, pending: { games, need } | null, titles: { earned: [{ label }], next: { label, what, have, need } | null } }
const identityBand = (y, { style, pending, titles }) => {
  let svg = ''
  const BLUE_ = '#7fb2ff'
  const bh = 104
  svg += panel(48, y, 804, bh, { fill: BLUE_, opacity: 0.1, stroke: BLUE_, rx: 20 })
  if (style) {
    svg += emojiImg(style.emoji, 70, y + 20, 64)
    svg += txt(152, y + 48, fitSize(style.label, 36, 680, { bold: true, min: 26 }), '#ffffff', style.label, { bold: true, anchor: 'start' })
    const rs = fitSize(style.reason, 24, 680, { min: 22 })
    svg += txt(152, y + 84, rs, MUTED, clip(style.reason, rs, 680), { anchor: 'start' })
  } else if (pending) {
    const left = Math.max(1, pending.need - pending.games)
    svg += txt(72, y + 46, 34, '#ffffff', 'SURNOM', { bold: true, anchor: 'start' })
    svg += txt(72, y + 82, 24, MUTED, `Encore ${left} partie${left > 1 ? 's' : ''} pour le découvrir (${pending.games}/${pending.need})`, { anchor: 'start' })
  }
  let h = bh

  const earned = titles?.earned || []
  if (earned.length) {
    // Pastilles de titres sur au plus 2 lignes ; le reste est résumé par « +N »
    let x = 48
    let row = 0
    let shown = 0
    const rowY = (r) => y + h + 16 + r * 58 + 29
    for (const t of earned) {
      const p = pill(x, rowY(row), t.label, GOLD, { size: 24, anchor: 'start' })
      if (x + p.w > 852) {
        if (row === 1) break
        row = 1
        x = 48
        const p2 = pill(x, rowY(row), t.label, GOLD, { size: 24, anchor: 'start' })
        svg += p2.svg
        x += p2.w + 12
      } else {
        svg += p.svg
        x += p.w + 12
      }
      shown++
    }
    if (shown < earned.length) svg += txt(852, rowY(row) + 8, 24, MUTED, `+${earned.length - shown}`, { anchor: 'end', bold: true })
    h += 16 + (row + 1) * 58
  }
  if (titles?.next) {
    const n = titles.next
    const line = `Prochain titre : ${n.label} (${n.have}/${n.need} ${n.what})`
    const s = fitSize(line, 24, 804, { min: 22 })
    svg += txt(52, y + h + 38, s, MUTED, clip(line, s, 804), { anchor: 'start' })
    h += 52
  }
  return { svg, h }
}

// entry : résultat de statsOf() (global) ou periodStatsOf() (semaine) • rank : { rank, total } ou null • recent : derniers rôles reçus
// level : levelOf(xp) • prestige : nombre de prestiges • period : 'week' | 'global' • periodLabel : « 23 nov. – 29 nov. » ou « Depuis le début »
export const statsCard = ({ entry: e, rank = null, recent = [], level = null, prestige = 0, period = 'global', periodLabel = '', identity = null }) => {
  const favorite = Object.entries(e.roles).sort((a, b) => b[1] - a[1])[0]?.[0] || 'villageois'
  const rate = pct(e.wins, e.played)
  const wolfGames = e.roles.loup || 0
  const villageGames = e.played - wolfGames
  const who = { name: e.name || '', num: e.jid.split('@')[0].split(':')[0] }

  let body = roleImg(favorite, 48, 36, 108)
  body += nameSvg(fitSegments(displaySegments(who, false), 46, 650), 186, 92, 46, '#ffffff')
  const sub = periodLabel || 'Statistiques du joueur'
  body += txt(186, 140, 26, MUTED, rank ? `${sub} • n° ${rank.rank} sur ${rank.total}` : sub, { anchor: 'start' })
  body += divider(HEADER_BOTTOM)

  let y = HEADER_BOTTOM + 30

  // Niveau et XP
  if (level) {
    const band = levelBand(y, level, prestige, period === 'week' ? e.xpWeek ?? 0 : null)
    body += band.svg
    y += band.h + 24
  }

  // Surnom et titres
  if (identity) {
    const band = identityBand(y, identity)
    body += band.svg
    y += band.h + 24
  }

  // Parties / victoires / taux
  const tw = 252
  body += tile(48, y, tw, 150, e.played, 'parties', BLUE) + tile(48 + tw + 24, y, tw, 150, e.wins, e.wins > 1 ? 'victoires' : 'victoire', GREEN) + tile(48 + 2 * (tw + 24), y, tw, 150, `${rate} %`, 'de victoires', GOLD)
  y += 150 + 30

  // Barre du taux de victoire
  body += panel(48, y, 804, 26, { opacity: 0.1, rx: 13 })
  if (rate > 0) body += panel(48, y, Math.max(26, (804 * rate) / 100), 26, { fill: GREEN, opacity: 1, rx: 13 })
  y += 26 + 38

  // Par camp
  const camp = (x, role, title, color, wins, games) =>
    panel(x, y, 392, 128, { fill: color, opacity: 0.11, stroke: color, rx: 20 }) +
    roleImg(role, x + 16, y + 20, 88) +
    txt(x + 122, y + 40, 26, MUTED, title, { anchor: 'start' }) +
    txt(x + 122, y + 86, 44, color, `${wins} / ${games}`, { bold: true, anchor: 'start' }) +
    txt(x + 122, y + 114, 22, MUTED, 'victoires / parties', { anchor: 'start' }) +
    txt(x + 392 - 20, y + 86, 30, '#ffffff', games ? `${pct(wins, games)} %` : '–', { bold: true, anchor: 'end' })
  body += camp(48, 'loup', 'EN LOUP-GAROU', ROLES.loup.color, e.winsWolf, wolfGames) + camp(460, 'villageois', 'EN VILLAGE', ROLES.villageois.color, e.winsVillage, villageGames)
  y += 128 + 24

  // Séries, survie, mairie
  body += mini(48, y, 392, '🔥', 'Série en cours', e.streak) + mini(460, y, 392, '⭐', period === 'week' ? 'Meilleure série' : 'Record de série', e.bestStreak)
  y += 92 + 16
  body += mini(48, y, 392, '💚', 'Survivant', `${e.survived} fois`) + mini(460, y, 392, '👑', 'Maire', `${e.mayor} fois`)
  y += 92 + 40

  // Rôles joués
  const played = ROLE_ORDER.filter((r) => e.roles[r]).sort((a, b) => e.roles[b] - e.roles[a])
  if (played.length) {
    body += txt(56, y + 8, 30, GOLD, 'RÔLES JOUÉS', { bold: true, anchor: 'start' })
    y += 30
    const max = e.roles[played[0]]
    for (const r of played) {
      body += roleImg(r, 56, y + 4, 56)
      body += txt(128, y + 38, 25, ROLES[r].color, ROLES[r].label, { bold: true, anchor: 'start' })
      body += panel(430, y + 16, 330, 22, { opacity: 0.08, rx: 11 }) + panel(430, y + 16, Math.max(22, (330 * e.roles[r]) / max), 22, { fill: ROLES[r].color, opacity: 0.9, rx: 11 })
      body += txt(W - 60, y + 38, 28, '#ffffff', `${e.roles[r]}`, { bold: true, anchor: 'end' })
      y += 62
    }
    y += 34
  }

  // Dernières parties
  if (recent.length) {
    body += txt(56, y + 8, 30, GOLD, 'DERNIÈRES PARTIES', { bold: true, anchor: 'start' })
    body += txt(W - 60, y + 8, 22, MUTED, 'la plus récente à gauche', { anchor: 'end' })
    y += 28
    recent.slice(0, 6).forEach((r, i) => {
      const x = 56 + i * 134
      body += panel(x, y, 116, 116, { fill: ROLES[r].color, opacity: 0.12, stroke: ROLES[r].color, rx: 18 }) + roleImg(r, x + 14, y + 14, 88)
    })
    y += 116 + 24
  }

  const H = y + 100
  body += divider(H - 84)
  body += txt(W / 2, H - 42, 25, MUTED, `${P}loup top : classement du groupe`)
  return toJpeg(svgPage(H, GOLD, body))
}
