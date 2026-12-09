# Klario Budget

[![Vérifications](https://github.com/Iboula/klario-budget/actions/workflows/ci.yml/badge.svg)](https://github.com/Iboula/klario-budget/actions/workflows/ci.yml)

Application mobile de budget personnel (PWA) et son API ASP.NET Core, déployées sur https://budget.klario.sn
à côté de la pile Klario du VPS (`/opt/klario`), derrière son nginx (`klario-nginx-1`).

```
app/                 l'application : index.html, js/app.js, css/app.css, service worker
app/vendor/          Ionic 8.8.21, ionicons 8.1.0 (icônes utilisées), Chart.js 4.6.1 — copiés, aucun CDN
server/              l'API : relais du chat Claude, notifications Web Push, sauvegardes
docker/              image du site statique
docker-compose.yml   budget-web + budget-api, branchés sur le réseau Docker de Klario
deploy/budget.conf   site nginx à placer dans /opt/klario/nginx-app/conf.d/
deploy/installer-vps.sh   installation sur le VPS (relançable)
```

## Installation (une seule fois)

1. **DNS chez OVH** : enregistrement `A budget → IP du VPS`. Vérifiez : `nslookup budget.klario.sn`.
2. **Dossier sur le VPS** (connecté en `klario`) :
   ```bash
   sudo mkdir -p /opt/klario-budget && sudo chown klario:klario /opt/klario-budget
   ```
3. **Secrets GitHub** (Settings → Secrets and variables → Actions) :
   - `VPS_HOST` : IP du VPS
   - `VPS_SSH_KEY` : clé SSH **privée** acceptée par l'utilisateur `klario`, sans phrase de passe
   - `VPS_KNOWN_HOSTS` (recommandé) : résultat de `ssh-keyscan -t ed25519 IP_DU_VPS`
   - `VPS_USER` (facultatif, `klario` par défaut), `VPS_PORT` (si autre que 22)
4. **Premier envoi** : Actions → Déploiement → *Run workflow*. Les fichiers arrivent dans `/opt/klario-budget`.
5. **Sur le VPS** :
   ```bash
   cd /opt/klario-budget && ./deploy/installer-vps.sh
   ```
   Le script : détecte le réseau de Klario, crée `.env` (clé de l'application, clés de notification),
   construit et démarre les conteneurs, crée le certificat **avant** d'ajouter la conf nginx,
   teste nginx et **retire la conf si le test échoue** (les autres sites ne sont jamais coupés),
   puis affiche la clé à coller dans l'appli.
6. **Chat** : `nano /opt/klario-budget/.env` → `Anthropic__ApiKey=...` → `docker compose up -d`.
7. **iPhone** : Safari → https://budget.klario.sn → Partager → *Sur l'écran d'accueil*.
   Puis roue dentée → Serveur (collez la clé), Sécurité (code + Face ID), Notifications (activer + tester).

## Déploiement automatique

À chaque fusion dans `main`, si les vérifications passent : envoi des fichiers, `docker compose up -d --build`,
puis contrôle de https://budget.klario.sn et `/api/health`. Le `.env` du serveur n'est jamais touché.

## Bon à savoir

- nginx résout `budget-web` et `budget-api` à chaque requête : si Klario Budget est arrêté,
  seul budget.klario.sn est en erreur.
- Données de l'API (abonnements, 30 dernières sauvegardes) : volume Docker `klario-budget_budget-data`.
- Journaux : `cd /opt/klario-budget && docker compose logs -f budget-api`.
- Les données de l'appli restent sur le téléphone ; sauvegardes automatiques dans Paramètres.
- L'API Claude est facturée à l'usage (modèle par défaut : `claude-haiku-5-5`).

## Interface

Ionic en mode iOS (onglets, grands titres, listes à glisser, feuilles modales, interrupteurs, curseur)
et Chart.js (répartition des dépenses, anneau d'épargne). Les bibliothèques sont copiées dans
`app/vendor/` : l'appli marche hors ligne et ne dépend d'aucun site extérieur. C'est la même base
que Capacitor utilisera pour l'App Store.
