#!/usr/bin/env bash
# À lancer UNE fois sur le VPS, en root, APRÈS setup-serveur.sh (et installer-api.sh si vous utilisez l'API).
# Crée l'utilisateur « deployer » utilisé par GitHub Actions, avec juste les droits nécessaires.
# Usage : sudo ./preparer-deploiement-auto.sh "ssh-ed25519 AAAA... github-klario-budget"
set -euo pipefail
PUBKEY="${1:?Usage: sudo ./preparer-deploiement-auto.sh \"<clé publique>\"}"
DOMAIN=budget.klario.sn

id deployer >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deployer
install -d -m 700 -o deployer -g deployer /home/deployer/.ssh
grep -qxF "$PUBKEY" /home/deployer/.ssh/authorized_keys 2>/dev/null || echo "$PUBKEY" >> /home/deployer/.ssh/authorized_keys
chown deployer:deployer /home/deployer/.ssh/authorized_keys && chmod 600 /home/deployer/.ssh/authorized_keys
command -v rsync >/dev/null || apt-get install -y rsync

# Le site lui appartient ; Nginx n'a besoin que de lire.
mkdir -p /var/www/$DOMAIN && chown -R deployer:www-data /var/www/$DOMAIN && chmod 755 /var/www/$DOMAIN

# L'API (si installée) : deployer remplace les fichiers, le service les lit.
if [ -d /opt/budget-api ]; then chown -R deployer:deployer /opt/budget-api && chmod -R a+rX /opt/budget-api; fi

# Seul droit sudo : redémarrer l'API.
echo 'deployer ALL=(root) NOPASSWD: /usr/bin/systemctl restart budget-api' > /etc/sudoers.d/deployer-budget
chmod 440 /etc/sudoers.d/deployer-budget && visudo -cf /etc/sudoers.d/deployer-budget

echo "Prêt. Empreinte du serveur à mettre dans le secret VPS_KNOWN_HOSTS (recommandé) :"
ssh-keyscan -t ed25519 localhost 2>/dev/null | sed "s/^localhost/$(hostname -I | awk '{print $1}')/"
