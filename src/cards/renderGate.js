// 🚦 Porte du moteur d’images : file d’attente (au plus N rendus en parallèle) + mode dégradé automatique.
//
// Tous les rendus (cartes privées, cartes publiques, stats…) passent par `renderGate.submit(fn)` (voir draw.js → toJpeg).
//  • File d’attente : au plus `concurrency` rendus à la fois, les autres attendent leur tour.
//  • Mode dégradé : après `failLimit` échecs d’affilée, un rendu trop long (`timeoutMs`) ou une file de plus de `maxPending`
//    rendus en attente, les nouvelles demandes sont refusées tout de suite (RenderUnavailable) : l’appelant bascule en texte.
//  • Reprise : toutes les `recoverMs`, UN rendu d’essai est autorisé ; s’il réussit, le mode normal revient.
// `onChange({ degraded, reason?, downMs? })` est appelé à chaque changement d’état (pour prévenir les admins).
import { RENDER_CONCURRENCY, RENDER_MAX_PENDING, RENDER_TIMEOUT_SECONDS, RENDER_FAIL_LIMIT, RENDER_RECOVER_SECONDS } from '../config.js'

export class RenderUnavailable extends Error {
  constructor(message) {
    super(message)
    this.name = 'RenderUnavailable'
  }
}

export const createRenderGate = ({
  concurrency = 2,
  maxPending = 24,
  timeoutMs = 20_000,
  failLimit = 3,
  recoverMs = 60_000,
  now = Date.now,
  onChange = () => {},
} = {}) => {
  const queue = []
  let running = 0
  let fails = 0
  let degraded = null // { reason, since, nextProbe }
  let probing = false

  const enterDegraded = (reason) => {
    if (degraded) return
    degraded = { reason, since: now(), nextProbe: now() + recoverMs }
    probing = false
    onChange({ degraded: true, reason })
  }

  const recover = () => {
    fails = 0
    if (!degraded) return
    const downMs = now() - degraded.since
    degraded = null
    probing = false
    onChange({ degraded: false, downMs })
  }

  const failed = (error, probe) => {
    if (probe) {
      // l’essai a échoué : on reste dégradé et on retentera plus tard
      probing = false
      if (degraded) degraded.nextProbe = now() + recoverMs
      return
    }
    fails++
    if (fails >= failLimit) enterDegraded(`${fails} échecs de rendu d’affilée (${error?.message || error})`)
  }

  const execute = async (job) => {
    // AbortSignal.timeout : indépendant de setTimeout (qui peut être accéléré dans les tests) et sans retenir le processus
    const signal = AbortSignal.timeout(timeoutMs)
    let onAbort
    const timeout = new Promise((_, reject) => {
      onAbort = () => reject(new Error(`rendu trop long (plus de ${Math.round(timeoutMs / 1000)} s)`))
      signal.addEventListener('abort', onAbort, { once: true })
    })
    try {
      const result = await Promise.race([job.fn(), timeout])
      if (job.probe) recover()
      else fails = 0
      job.resolve(result)
    } catch (e) {
      failed(e, job.probe)
      job.reject(e)
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
  }

  const pump = () => {
    while (running < concurrency && queue.length) {
      const job = queue.shift()
      running++
      execute(job).finally(() => {
        running--
        pump()
      })
    }
  }

  const submit = (fn) => {
    const probe = !!degraded && !probing && now() >= degraded.nextProbe
    if (degraded && !probe) return Promise.reject(new RenderUnavailable(`moteur d’images en mode dégradé : ${degraded.reason}`))
    if (!probe && queue.length >= maxPending) {
      enterDegraded(`file d’attente saturée (${queue.length} images en attente)`)
      return Promise.reject(new RenderUnavailable('moteur d’images surchargé'))
    }
    if (probe) probing = true
    return new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject, probe })
      pump()
    })
  }

  const state = () => ({ degraded: !!degraded, reason: degraded?.reason ?? null, pending: queue.length, running })
  return { submit, state }
}

// Alerte (admins) : branchée au démarrage par main.js
let alertHook = () => {}
export const setRenderAlert = (fn) => {
  alertHook = fn
}

export const renderGate = createRenderGate({
  concurrency: RENDER_CONCURRENCY,
  maxPending: RENDER_MAX_PENDING,
  timeoutMs: RENDER_TIMEOUT_SECONDS * 1000,
  failLimit: RENDER_FAIL_LIMIT,
  recoverMs: RENDER_RECOVER_SECONDS * 1000,
  onChange: (ev) => {
    try {
      alertHook(ev)
    } catch (e) {
      console.error('[loup-garou] alerte du moteur d’images impossible :', e.message)
    }
  },
})
