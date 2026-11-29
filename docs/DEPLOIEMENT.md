# Déployer le bot avec Docker + CI/CD (version simple)

## Le principe

Le bot tourne dans un conteneur Docker, **construit depuis le dossier du bot sur ton VPS**.
À chaque `git push` sur la branche `master` :

```
git push  ──►  GitHub teste le code  ──►  si OK : GitHub se connecte en SSH à ton VPS
                                           ──►  git pull  +  docker compose up -d --build
```

Tu modifies le code, tu fais `git push`, et quelques minutes plus tard la nouvelle version tourne. Si un test échoue, rien n'est déployé.

Ta session WhatsApp (`auth/`), ta base de données (`data/`) et ta configuration (`.env`) restent **dans le dossier du bot**, hors de git : elles ne sont jamais écrasées.

---

## À faire une seule fois

### 1. Sur le VPS : vérifier le dossier du bot

```bash
cd /chemin/du/bot          # le dossier où le dépôt est cloné
git status                 # ne doit rien montrer d'important (voir note)
git pull                   # doit fonctionner SANS demander de mot de passe
docker ps                  # doit fonctionner SANS sudo
cat .env                   # vérifie PAIRING_NUMBER ; supprime les lignes AUTH_DIR= et DATA_DIR= si elles existent
pwd                        # note ce chemin : ce sera DEPLOY_PATH
whoami                     # note ce nom : ce sera DEPLOY_USER
```

- **Note sur `git status`** : à chaque déploiement, le dossier du VPS devient *exactement* la version de GitHub. Si tu as modifié des fichiers suivis par git directement sur le VPS, ces modifications seront écrasées : fais-les plutôt sur ton PC. (`.env`, `auth/` et `data/` ne sont pas concernés.)
- Si `git pull` demande un mot de passe → dis-le, il faut donner au VPS un accès en lecture au dépôt.
- Si `docker ps` dit « permission denied » → `sudo usermod -aG docker $USER`, puis déconnecte-toi et reconnecte-toi.

### 2. Sur le VPS : créer la clé que GitHub utilisera pour se connecter

```bash
ssh-keygen -t ed25519 -C "github-actions" -f ~/.ssh/github_deploy -N ""
cat ~/.ssh/github_deploy.pub >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys

# test (doit afficher la liste des conteneurs, même vide) :
ssh -i ~/.ssh/github_deploy -o StrictHostKeyChecking=accept-new $(whoami)@localhost "docker ps"

cat ~/.ssh/github_deploy                      # → à copier dans DEPLOY_SSH_KEY (TOUT, lignes BEGIN/END comprises)
ssh-keyscan -t ed25519 ADRESSE_IP_DU_VPS      # → à copier dans DEPLOY_KNOWN_HOSTS
```

Quand tu as copié la clé privée dans GitHub (étape 3), supprime-la du VPS : `rm ~/.ssh/github_deploy`.

### 3. Sur GitHub : créer les secrets

Dépôt → *Settings* → *Secrets and variables* → *Actions* → *New repository secret* :

| Nom | Valeur |
|---|---|
| `DEPLOY_HOST` | l'adresse IP du VPS |
| `DEPLOY_USER` | le résultat de `whoami` |
| `DEPLOY_PATH` | le résultat de `pwd` |
| `DEPLOY_SSH_KEY` | le contenu de `~/.ssh/github_deploy` |
| `DEPLOY_KNOWN_HOSTS` | *(recommandé)* la ligne de `ssh-keyscan` |
| `DEPLOY_PORT` | *(seulement si ton SSH n'est pas sur le port 22)* |

### 4. Arrêter l'ancien bot (pm2)

**Deux instances ne doivent jamais utiliser la même session WhatsApp** : elles se déconnecteraient mutuellement en boucle. Fais-le juste avant l'étape 5, hors partie en cours :

```bash
pm2 list
pm2 delete NOM_DU_BOT
pm2 save                   # important : sinon pm2 relancerait l'ancien bot au redémarrage du VPS
```

(Ne touche pas aux autres applications éventuelles de pm2.)

### 5. Envoyer le nouveau code (depuis ton PC)

Dans ton clone du dépôt, copie le contenu de l'archive par-dessus (fichiers cachés compris), puis :

```bash
cp -a /chemin/vers/wolfBot-master/. .      # le « . » final est important
git rm -f ecosystem.config.cjs 2>/dev/null # ancien fichier pm2, devenu inutile
git add -A
git status                                 # LIS la liste : jamais .env, auth/, data/ ni node_modules/
git commit -m "Docker et CI/CD"
git push origin master
```

### 6. Vérifier

- Sur GitHub, onglet **Actions** : *Lint et tests* puis *Déploiement sur le VPS* doivent passer au vert (3 à 6 minutes la première fois).
- Sur le VPS : `docker compose ps` doit afficher **`(healthy)`**.
- Dans un groupe : `/loup`.

Comme ta session `auth/` est dans le même dossier, **le bot se reconnecte tout seul** : pas besoin de relier le téléphone. Sinon, `docker compose logs -f wolfbot` affiche le code de jumelage à saisir dans *WhatsApp → Appareils connectés → Associer avec un numéro de téléphone*.

---

## Au quotidien

| Je veux… | Je fais… |
|---|---|
| Modifier le bot | Je change le code sur mon PC, `git push origin master`. |
| Tester avant de publier | Je crée une branche et ouvre une *pull request* : les tests tournent, rien n'est déployé. |
| Voir les logs | `docker compose logs -f wolfbot` (dans le dossier du bot) |
| Redémarrer | `docker compose restart wolfbot` |
| Voir l'état | `docker compose ps` (`healthy` = connecté à WhatsApp) |
| Redéployer sans changer le code | Onglet *Actions* → *Déploiement* → *Run workflow* |
| Lancer les tests chez moi | `npm ci && npm run lint && npm test` |

**Parties en cours pendant un déploiement :** le bot redémarre (≈ 15 s). Les parties sont sauvegardées à chaque début de nuit et de jour et **reprennent automatiquement** au début de la phase en cours.

### Revenir en arrière

- **Le plus simple :** onglet *Actions* → ouvre une exécution passée qui marchait → *Re-run all jobs* : elle redéploie **cette** version.
- **Sur le VPS :** `git reset --hard IDENTIFIANT_DU_COMMIT && docker compose up -d --build`.

### Sauvegardes

Tout ce qui compte est dans `auth/` (session) et `data/` (statistiques). Dans le dossier du bot :

```bash
tar czf ~/wolfbot-$(date +%F).tgz auth data
```

Automatique chaque nuit à 3 h, 14 jours conservés (`crontab -e`) :

```
0 3 * * * cd /chemin/du/bot && mkdir -p ~/backups && tar czf ~/backups/wolfbot-$(date +\%F).tgz auth data && find ~/backups -name 'wolfbot-*.tgz' -mtime +14 -delete
```

Pour restaurer : arrête le bot (`docker compose stop`), décompresse l'archive dans le dossier du bot, relance (`docker compose up -d`).

> ⚠️ **Ne lance jamais `git clean -x`** dans le dossier du bot : il supprimerait `auth/`, `data/` et `.env`.

---

## Dépannage

| Symptôme | Cause probable et solution |
|---|---|
| Job **Lint et tests** en échec | Lis le message. Reproduis chez toi : `npm ci && npm run lint && npm test`. |
| `Permission denied (publickey)` | `DEPLOY_SSH_KEY` mal copié (il faut **tout** le fichier) ou clé publique absente de `~/.ssh/authorized_keys`. |
| `Host key verification failed` | `DEPLOY_KNOWN_HOSTS` incorrect : refais `ssh-keyscan` avec la bonne adresse. |
| `git fetch` échoue sur le VPS | `git pull` demande un mot de passe ou n'a pas accès au dépôt (étape 1). |
| `detected dubious ownership` | Le dossier du bot appartient à un autre utilisateur que `DEPLOY_USER`. Utilise le propriétaire (`ls -ld .`). |
| Erreur pendant `docker compose up --build` | Copie-moi les dernières lignes du log du job : c'est la première vraie construction de l'image. |
| Construction « Killed » | Mémoire insuffisante sur le VPS : ajoute du swap (`fallocate -l 1G /swapfile …`) et dis-le-moi. |
| `permission denied` sur `auth/` ou `data/` | Un ancien fichier appartient à un autre utilisateur (ex. root via pm2) : `sudo chown -R $(id -u):$(id -g) auth data`. |
| `docker compose ps` affiche `unhealthy` | Le bot n'est pas connecté à WhatsApp : pas encore lié, ou appareil retiré du téléphone. `docker compose logs -f wolfbot`. |
| Le bot se déconnecte en boucle | L'ancien bot pm2 tourne encore : `pm2 list` (étape 4). |
| Rien ne se passe après le `git push` | Vérifie que tu pousses sur `master` et que les Actions sont activées sur le dépôt. |
