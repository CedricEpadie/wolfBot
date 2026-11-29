// 🐺 LOUP-GAROU — point d’entrée : vérifie les ressources puis lance la connexion WhatsApp
import { ROLE_DELIVERY, INFO_DELIVERY, RENDER_RECOVER_SECONDS } from './config.js'
import { ROLES, ROLE_ORDER } from './game/roles.js'
import { loadNameAssets, loadEmoji } from './cards/assets.js'
import { bigCard, listCard } from './cards/render.js'
import { rulesCard, rolesCard, compositionCard } from './cards/infoCards.js'
import { start } from './whatsapp/connection.js'
import { stopHeartbeat } from './health.js'
import { setRenderAlert } from './cards/renderGate.js'
import { notifyAdmins } from './whatsapp/admins.js'

// Arrêt demandé (docker stop, déploiement…) : les parties en cours sont sauvegardées à chaque début de nuit/jour
// et reprises automatiquement au prochain démarrage.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`[loup-garou] ${signal} reçu : arrêt du bot (les parties en cours seront reprises au redémarrage).`)
    stopHeartbeat()
    process.exit(0)
  })
}

process.on('unhandledRejection', (e) => console.error('unhandledRejection :', e))
process.on('uncaughtException', (e) => console.error('uncaughtException :', e))

// Moteur d’images en difficulté : le bot passe seul en cartes texte et prévient les admins (ADMIN_NUMBERS) ; retour auto à l’image
setRenderAlert((ev) =>
  ev.degraded
    ? notifyAdmins(`⚠️ *Loup-Garou* : le moteur d’images est en difficulté (${ev.reason}).\nLe bot envoie ses cartes en *texte* en attendant. Nouvel essai d’image dans ${RENDER_RECOVER_SECONDS} s.`, { key: 'render-down' })
    : notifyAdmins(`✅ *Loup-Garou* : le moteur d’images est rétabli (panne de ${Math.round(ev.downMs / 1000)} s). Les cartes en image sont de retour.`, { key: 'render-up' })
)

loadNameAssets()
try {
  loadEmoji() // aussi nécessaire aux cartes d’information (règles, rôles, composition)
} catch (e) {
  console.warn('[loup-garou] emojis des rôles indisponibles :', e.message)
}

// Vérifie au démarrage que les cartes peuvent être générées (emojis, polices, sharp)
if (ROLE_DELIVERY === 'photo') {
  try {
    for (const r of ROLE_ORDER) {
      await bigCard({ role: r, title: ROLES[r].label, subtitle: ROLES[r].camp, lines: ROLES[r].lines })
    }
    await listCard({ role: 'garde', title: 'TEST', subtitle: 'test', items: [{ name: 'Test', num: '0000' }], notes: ['ok'] })
  } catch (e) {
    console.error(
      `❌ Impossible de générer les cartes (${e.message}).\n` +
        `   Vérifie que « yarn install » a bien installé sharp et que les dossiers assets/ et fonts/ sont présents,\n` +
        `   ou mets ROLE_DELIVERY=text dans .env (cartes en texte, sans image).`
    )
    process.exit(1)
  }
}

// Les cartes d’information publiques ne bloquent pas le démarrage : en cas de problème, le bot enverra du texte
if (INFO_DELIVERY === 'photo') {
  try {
    await Promise.all([rulesCard(), rolesCard(), compositionCard({ highlight: 6 })])
  } catch (e) {
    console.warn(`[loup-garou] cartes d’information impossibles (${e.message}) : les règles et rôles seront envoyés en texte.`)
  }
}

start().catch((e) => {
  console.error('Démarrage impossible :', e)
  process.exit(1)
})
