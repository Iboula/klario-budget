#!/usr/bin/env bash
# Sur votre ORDINATEUR (SDK .NET 8 installé) : compile et envoie l'API sur le VPS.
# Usage : ./server/deploy/installer-api.sh utilisateur@IP_DU_VPS
set -euo pipefail
TARGET="${1:?Usage: ./server/deploy/installer-api.sh utilisateur@ip-du-vps}"
cd "$(dirname "$0")/.."
dotnet publish -c Release -r linux-x64 --self-contained true -p:PublishSingleFile=true -o ./out
rsync -avz --delete ./out/ "$TARGET:/tmp/budget-api/"
scp deploy/budget-api.service deploy/budget-api.env.exemple "$TARGET:/tmp/"
ssh -t "$TARGET" 'set -e
  sudo id budget-api >/dev/null 2>&1 || sudo useradd --system --no-create-home --shell /usr/sbin/nologin budget-api
  sudo mkdir -p /opt/budget-api /var/lib/budget-api
  sudo rsync -a --delete /tmp/budget-api/ /opt/budget-api/
  sudo chown -R budget-api:budget-api /var/lib/budget-api
  sudo cp /tmp/budget-api.service /etc/systemd/system/
  if [ ! -f /etc/budget-api.env ]; then
    sudo cp /tmp/budget-api.env.exemple /etc/budget-api.env; sudo chmod 600 /etc/budget-api.env
    KEY=$(openssl rand -base64 32 | tr -d "=+/" | cut -c1-32)
    sudo sed -i "s|^App__Key=.*|App__Key=$KEY|" /etc/budget-api.env
    VAP=$(/opt/budget-api/BudgetServer vapid)
    sudo sed -i "s|^Vapid__PublicKey=.*|$(echo "$VAP" | grep PublicKey)|; s|^Vapid__PrivateKey=.*|$(echo "$VAP" | grep PrivateKey)|" /etc/budget-api.env
    echo; echo ">>> Clé de l application à copier dans Paramètres > Serveur : $KEY"
    echo ">>> Ajoutez votre clé Claude : sudo nano /etc/budget-api.env (Anthropic__ApiKey)"
  fi
  sudo systemctl daemon-reload && sudo systemctl enable --now budget-api && sudo systemctl restart budget-api
  sleep 2 && curl -fsS http://127.0.0.1:5080/api/health && echo " API OK"'
