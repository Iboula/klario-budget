# Klario Budget

[![Vérifications](https://github.com/Iboula/klario-budget/actions/workflows/ci.yml/badge.svg)](https://github.com/Iboula/klario-budget/actions/workflows/ci.yml)

Application mobile de budget personnel (PWA) et son API ASP.NET Core.

```
app/      l'application (HTML/JS, service worker, manifeste, icônes)
server/   l'API : relais du chat Claude, notifications Web Push, sauvegardes
deploy/   configuration Nginx et scripts de déploiement pour budget.klario.sn
```

## Déploiement sur https://budget.klario.sn

Application statique (PWA) : aucun serveur applicatif, juste Nginx en HTTPS.

## 1. DNS (une fois)
Chez le gestionnaire de klario.sn, ajoutez :
    Type A    Nom : budget    Valeur : IP de votre VPS Contabo
Attendez que `ping budget.klario.sn` réponde avec l'IP du VPS.

## 2. Serveur (une fois)
Copiez le dossier `deploy/` sur le VPS puis :
    sudo ./deploy/setup-serveur.sh votre@courriel
Installe Nginx, le site, et le certificat HTTPS Let's Encrypt (renouvelé automatiquement).

## 3. Déployer (à chaque mise à jour)
Depuis votre ordinateur, à la racine du dépôt :
    ./deploy/deployer.sh utilisateur@IP_DU_VPS
Le script change la version du cache hors ligne puis envoie les fichiers.

## 4. Sur l'iPhone
Safari → https://budget.klario.sn → Partager → « Sur l'écran d'accueil ».
Ouvrez l'appli depuis l'icône, puis onglet Budget :
- Sécurité → « Activer le verrou » (code 4 à 6 chiffres) → « Activer Face ID ».
- Notifications → « Activer les notifications ».

## Bon à savoir
- Les données restent sur le téléphone (pas dans votre compte Claude). Faites des sauvegardes
  avec « Copier mes données ».
- Le verrou protège l'accès à l'appli sur ce téléphone ; il ne chiffre pas les données.
  Code oublié et Face ID impossible → « Effacer et recommencer » (efface les données de l'appareil).
- Face ID est lié au domaine : s'il change, réactivez-le dans Sécurité.
- iPhone : les alertes s'affichent à l'ouverture. Les rappels appli fermée demandent le serveur
  Web Push (ASP.NET Core) — prochaine étape.

## API (chat, notifications iPhone, sauvegardes sur le serveur) — dossier server/

ASP.NET Core 8, un seul service, écoute en local sur 127.0.0.1:5080 ; Nginx publie /api.
Je n'ai pas pu le compiler de mon côté : lancez d'abord `cd server && dotnet build` et signalez-moi toute erreur.

1. Sur votre ordinateur (SDK .NET 8) :  ./server/deploy/installer-api.sh utilisateur@IP_DU_VPS
   - compile, envoie, crée le service systemd `budget-api` et /etc/budget-api.env
   - génère la clé de l'application et les clés VAPID, et AFFICHE la clé de l'application
2. Sur le VPS : sudo nano /etc/budget-api.env  → collez votre clé Claude (Anthropic__ApiKey)
   puis : sudo systemctl restart budget-api
3. Rechargez Nginx avec la nouvelle conf (bloc location /api/) :
   sudo cp deploy/budget.klario.sn.conf /etc/nginx/sites-available/budget.klario.sn && sudo nginx -t && sudo systemctl reload nginx
   (Si certbot a déjà modifié le fichier, ajoutez seulement le bloc « location /api/ » dans le server 443.)
4. Dans l'appli : roue dentée → Serveur → collez la clé → OK.
   Puis Notifications → Activer → « Envoyer une notification de test ».

Coûts : l'API Claude est facturée à l'usage (modèle par défaut : claude-haiku-5-5, le plus économique).
Sécurité : la clé Claude reste dans /etc/budget-api.env (chmod 600), jamais dans le téléphone.
Données : /var/lib/budget-api (abonnements push, 30 dernières sauvegardes).
Journal : sudo journalctl -u budget-api -f

## Déploiement automatique (GitHub Actions)

À chaque fusion dans `main`, si les vérifications passent, GitHub déploie l'application
(et l'API si elle est installée), puis vérifie que https://budget.klario.sn répond.
On peut aussi le lancer à la main : onglet **Actions → Déploiement → Run workflow**.

Mise en place, une seule fois :

1. Sur votre ordinateur, créez une clé réservée au déploiement :
       ssh-keygen -t ed25519 -f klario-deploy -N "" -C github-klario-budget
2. Sur le VPS (après setup-serveur.sh, et installer-api.sh pour l'API) :
       sudo ./deploy/preparer-deploiement-auto.sh "$(cat klario-deploy.pub)"
   Le script crée l'utilisateur `deployer` (seul droit sudo : redémarrer l'API)
   et affiche l'empreinte du serveur.
3. GitHub → Settings → Secrets and variables → Actions → New repository secret :
   - `VPS_HOST` : IP du VPS
   - `VPS_SSH_KEY` : tout le contenu du fichier `klario-deploy` (clé privée)
   - `VPS_KNOWN_HOSTS` : la ligne d'empreinte affichée à l'étape 2 (recommandé)
   - `VPS_PORT` : seulement si SSH n'écoute pas sur 22
4. Supprimez ensuite `klario-deploy` de votre ordinateur, ou rangez-le en lieu sûr.

Les clés de l'API (Claude, VAPID, clé de l'application) restent dans /etc/budget-api.env
sur le VPS : le déploiement ne les touche jamais.
