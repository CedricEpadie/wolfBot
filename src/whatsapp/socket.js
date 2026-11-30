// 🔗 Socket WhatsApp courant.
// `sock` est une « live binding » ES : tous les modules qui l’importent voient automatiquement
// le nouveau socket après une reconnexion (setSock).
export let sock = null
export const setSock = (s) => {
  sock = s
}
// Vrai tant que le bot est connecté à WhatsApp (les tâches planifiées n’envoient rien hors connexion)
export let connected = false
export const setConnected = (v) => {
  connected = !!v
}
