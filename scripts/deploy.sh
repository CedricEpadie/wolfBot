#!/usr/bin/env bash
# Déploiement sur le VPS — exécuté À DISTANCE par le workflow GitHub Actions (ssh … 'bash -s' < scripts/deploy.sh).
# Variables attendues : DEPLOY_PATH (dossier du bot cloné sur le VPS) et COMMIT (version à déployer).
set -euo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH manquant}"
: "${COMMIT:?COMMIT manquant}"
BRANCH="${BRANCH:-master}"
WAIT_SECONDS="${WAIT_SECONDS:-180}"
POLL_SECONDS="${POLL_SECONDS:-5}"

cd "$DEPLOY_PATH"

# 1) Code : le dossier du VPS devient EXACTEMENT la version poussée (les fichiers ignorés par git — .env, auth/, data/ — ne sont pas touchés)
echo "▶ Mise à jour du code → ${COMMIT:0:7}"
git fetch --prune origin "$BRANCH"
git reset --hard "$COMMIT"
echo "  $(git log -1 --pretty='%h %s')"

# 2) Le conteneur tourne avec le même utilisateur que le propriétaire du dossier : pas de problème de droits sur auth/ et data/
mkdir -p auth data
touch .env
for pair in "BOT_UID=$(id -u)" "BOT_GID=$(id -g)"; do
  key="${pair%%=*}"
  if grep -qE "^${key}=" .env; then sed -i "s|^${key}=.*|${pair}|" .env; else echo "$pair" >> .env; fi
done

# 3) Construction de l'image et (re)lancement du conteneur
echo "▶ Construction et démarrage du conteneur…"
docker compose up -d --build --remove-orphans

# 4) Attend que le conteneur soit « healthy » (= connecté à WhatsApp)
echo "▶ Attente du démarrage (max ${WAIT_SECONDS} s)…"
deadline=$((SECONDS + WAIT_SECONDS))
status=""
while [ "$SECONDS" -lt "$deadline" ]; do
  status="$(docker inspect -f '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' wolfbot 2>/dev/null || echo 'absent|none')"
  case "$status" in
    running\|healthy) echo "✅ Bot démarré et connecté à WhatsApp."; docker image prune -f >/dev/null; exit 0 ;;
    exited*|dead*|absent*|restarting*) echo "❌ Le conteneur ne tourne pas ($status). Dernières lignes :"; docker compose logs --tail=60 wolfbot; exit 1 ;;
  esac
  sleep "$POLL_SECONDS"
done

# Il tourne, mais n'est pas (encore) « healthy » : typiquement en attente de la liaison WhatsApp.
echo "⚠️  Le bot tourne mais n'est pas connecté à WhatsApp (état : $status)."
echo "    Regarde les logs sur le VPS : docker compose logs -f wolfbot"
docker compose logs --tail=25 wolfbot
docker image prune -f >/dev/null
exit 0
