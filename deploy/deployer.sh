#!/usr/bin/env bash
# À lancer depuis votre ordinateur, dans le dossier de l'application.
# Usage : ./deploy/deployer.sh utilisateur@IP_DU_VPS
set -euo pipefail
TARGET="${1:?Usage: ./deploy/deployer.sh utilisateur@ip-du-vps}"
DOMAIN=budget.klario.sn
cd "$(dirname "$0")/.."

# Nouvelle version du cache hors ligne à chaque déploiement
STAMP=$(date +%Y%m%d%H%M)
sed -i.bak -E "s/const VERSION = '[^']+'/const VERSION = 'budget-$STAMP'/" app/sw.js && rm -f app/sw.js.bak

rsync -avz --delete --chmod=D755,F644 \
  app/index.html app/manifest.json app/sw.js app/icon.svg app/icon-192.png app/icon-512.png \
  "$TARGET:/var/www/$DOMAIN/"

echo "Déployé : https://$DOMAIN (version budget-$STAMP)"
