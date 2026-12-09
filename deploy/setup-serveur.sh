#!/usr/bin/env bash
# À lancer UNE fois sur le VPS (Ubuntu/Debian), en root ou avec sudo.
# Prérequis : un enregistrement DNS A "budget" -> IP du VPS dans la zone klario.sn
set -euo pipefail
DOMAIN=budget.klario.sn
EMAIL="${1:?Usage: sudo ./setup-serveur.sh votre@courriel}"

apt-get update
apt-get install -y nginx certbot python3-certbot-nginx

mkdir -p /var/www/$DOMAIN
cp "$(dirname "$0")/$DOMAIN.conf" /etc/nginx/sites-available/$DOMAIN
ln -sf /etc/nginx/sites-available/$DOMAIN /etc/nginx/sites-enabled/$DOMAIN
nginx -t && systemctl reload nginx

# Certificat HTTPS gratuit (Let's Encrypt), renouvelé automatiquement
certbot --nginx -d $DOMAIN --non-interactive --agree-tos -m "$EMAIL" --redirect
systemctl reload nginx
echo "Serveur prêt : https://$DOMAIN"
