// 🎖️ Titres : des récompenses à vie, gagnées en atteignant un seuil (« Menteur né » après 5 victoires en loup…).
// t (voir insights.js → titleStats) : winsWolf, unmasked (loups démasqués), survived, mayor, bestStreak, played, prestige
// Pour ajouter un titre : une entrée ici (id unique, label, what = ce que compte le seuil, need, value).
export const TITLES = [
  { id: 'menteur', label: 'Menteur né', what: 'victoires en loup', need: 5, value: (t) => t.winsWolf },
  { id: 'detective', label: 'Détective', what: 'loups démasqués', need: 5, value: (t) => t.unmasked },
  { id: 'increvable', label: 'Increvable', what: 'parties survécues', need: 15, value: (t) => t.survived },
  { id: 'elu', label: 'Élu du peuple', what: 'mandats de maire', need: 5, value: (t) => t.mayor },
  { id: 'lancee', label: 'Sur une lancée', what: 'victoires d’affilée', need: 5, value: (t) => t.bestStreak },
  { id: 'veteran', label: 'Vétéran', what: 'parties jouées', need: 30, value: (t) => t.played },
  { id: 'legende', label: 'Légende', what: 'prestige', need: 1, value: (t) => t.prestige },
]

// { earned: [titres gagnés, dans l’ordre du catalogue], next: { label, what, have, need } | null }
// « next » = le titre non gagné le plus proche (en proportion), pour les défis presque réussis.
export const titleProgress = (t) => {
  const earned = []
  let next = null
  for (const ti of TITLES) {
    const have = ti.value(t) || 0
    if (have >= ti.need) earned.push(ti)
    else if (!next || have / ti.need > next.have / next.need) next = { label: ti.label, what: ti.what, have, need: ti.need }
  }
  return { earned, next }
}
