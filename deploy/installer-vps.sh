#!/usr/bin/env bash
# Installation de Klario Budget sur le VPS Klario, à côté de la pile /opt/klario.
# À lancer par l'utilisateur klario, depuis /opt/klario-budget :  ./deploy/installer-vps.sh
# Relançable sans risque : chaque étape vérifie ce qui existe déjà.
set -euo pipefail
cd "$(dirname "$0")/.."
DOMAIN=budget.klario.sn
KLARIO=/opt/klario
EMAIL="${CERTBOT_EMAIL:-diemeiboukhalil@gmail.com}"
NGINX=klario-nginx-1
CONF="$KLARIO/nginx-app/conf.d/budget.conf"

echo "== 1. Réseau Docker de la pile Klario =="
NET=$(docker inspect "$NGINX" -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' | awk '{print $1}')
[ -n "$NET" ] || { echo "Conteneur $NGINX introuvable : la pile Klario tourne-t-elle ?"; exit 1; }
echo "Réseau : $NET"

echo "== 2. Fichier .env =="
if [ ! -f .env ]; then
  cp .env.example .env && chmod 600 .env
  KEY=$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32)
  sed -i "s|^App__Key=.*|App__Key=$KEY|" .env
  echo "Clé de l'application générée."
fi
sed -i "s|^KLARIO_NETWORK=.*|KLARIO_NETWORK=$NET|" .env

echo "== 3. Construction et démarrage =="
docker compose build
if ! grep -q '^Vapid__PublicKey=.\+' .env; then
  VAP=$(docker compose run --rm --no-deps budget-api vapid | tr -d '\r')
  PUB=$(echo "$VAP" | sed -n 's/^Vapid__PublicKey=//p'); PRIV=$(echo "$VAP" | sed -n 's/^Vapid__PrivateKey=//p')
  [ -n "$PUB" ] && [ -n "$PRIV" ] || { echo "Échec de la génération des clés VAPID"; exit 1; }
  sed -i "s|^Vapid__PublicKey=.*|Vapid__PublicKey=$PUB|; s|^Vapid__PrivateKey=.*|Vapid__PrivateKey=$PRIV|" .env
  echo "Clés de notification générées."
fi
docker compose up -d
sleep 3
docker compose ps

echo "== 4. Certificat HTTPS (avant la configuration nginx) =="
if docker exec "$NGINX" test -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem"; then
  echo "Certificat déjà présent."
else
  IP=$(curl -fsS https://api.ipify.org || true)
  DNS=$(getent hosts "$DOMAIN" | awk '{print $1}' | head -1 || true)
  if [ -n "$IP" ] && [ "$DNS" != "$IP" ]; then
    echo "Le DNS de $DOMAIN pointe vers '${DNS:-rien}', pas vers ce serveur ($IP)."
    echo "Ajoutez chez OVH un enregistrement A : budget -> $IP, attendez la propagation, puis relancez ce script."
    exit 1
  fi
  (cd "$KLARIO" && docker compose run --rm --entrypoint '' certbot certbot certonly --webroot --webroot-path=/var/www/certbot \
     --email "$EMAIL" --agree-tos --no-eff-email -d "$DOMAIN")
fi

echo "== 5. Configuration nginx (avec retour arrière si le test échoue) =="
cp deploy/budget.conf "$CONF"
if docker exec "$NGINX" nginx -t; then
  docker exec "$NGINX" nginx -s reload
else
  rm -f "$CONF"
  echo "nginx -t a échoué : configuration retirée, les autres sites ne sont pas touchés."
  exit 1
fi

echo "== 6. Vérification =="
sleep 2
curl -fsS "https://$DOMAIN/api/health" && echo " -> API OK"
curl -fsS -o /dev/null "https://$DOMAIN/" && echo "Application OK : https://$DOMAIN"
echo
echo "Clé à coller dans l'appli (roue dentée > Serveur) : $(sed -n 's/^App__Key=//p' .env)"
grep -q '^Anthropic__ApiKey=.\+' .env || echo "Pour activer le chat : nano .env (Anthropic__ApiKey=...), puis : docker compose up -d"
