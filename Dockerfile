# syntax=docker/dockerfile:1
#
# Image du bot Loup-Garou (WhatsApp / Baileys).  Build : docker build -t wolfbot:local .
#
# Deux étapes : les dépendances de production sont installées à part, puis recopiées dans l'image finale
# (pas d'outils de build ni de devDependencies dans l'image qui tourne).

############################################
# 1) Dépendances de production uniquement
############################################
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# npm ci = installation EXACTEMENT conforme à package-lock.json (builds reproductibles)
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

############################################
# 2) Image finale
############################################
FROM node:22-bookworm-slim

# Emplacements des données persistantes : montés en volumes (voir docker-compose.yml)
ENV NODE_ENV=production \
    AUTH_DIR=/app/auth \
    DATA_DIR=/app/data

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json index.js healthcheck.js DEJAVU-LICENSE.txt NOTO-EMOJI-LICENSE.txt ./
COPY src ./src
COPY assets ./assets
COPY fonts ./fonts

# L'utilisateur « node » (non-root) doit pouvoir écrire dans les volumes ; un volume neuf hérite de ces droits
RUN mkdir -p /app/auth /app/data && chown -R node:node /app/auth /app/data
USER node
VOLUME ["/app/auth", "/app/data"]

# « healthy » = le bot est connecté à WhatsApp (il écrit data/heartbeat toutes les 30 s tant qu'il l'est)
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 CMD ["node", "healthcheck.js"]

CMD ["node", "index.js"]
