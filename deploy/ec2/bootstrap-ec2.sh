#!/usr/bin/env bash
# Amazon EC2 (Ubuntu 22.04 / 24.04) one-time server bootstrap for Yummy Bites Cafe + Demo Cafe.
set -euo pipefail

echo "=== Installing Node.js 20, Python 3 venv, Nginx, Certbot, and PM2 ==="
sudo apt-get update -y
sudo apt-get install -y curl git build-essential python3 python3-venv python3-pip nginx certbot python3-certbot-nginx

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

sudo npm install -g pm2

APP_DIR="${APP_DIR:-$HOME/restro}"
if [ ! -d "$APP_DIR" ]; then
  echo "Clone your master repo into $APP_DIR first: git clone https://github.com/VIDITshah123/restro.git $APP_DIR"
  exit 1
fi

echo "=== Installing Node server dependencies ==="
cd "$APP_DIR/server"
npm ci --omit=dev

echo "=== Setting up Python AI virtual environment ==="
cd "$APP_DIR/ai-service"
python3 -m venv venv
./venv/bin/pip install --upgrade pip
./venv/bin/pip install -r requirements.txt

echo "=== Next Steps ==="
echo "1. Create $APP_DIR/server/.env.yummy-bites and $APP_DIR/server/.env.demo-cafe (see deploy/env-templates/)"
echo "2. Start all 4 services: pm2 start $APP_DIR/deploy/ec2/ecosystem.config.cjs && pm2 save && pm2 startup"
echo "3. Copy nginx config: sudo cp $APP_DIR/deploy/ec2/nginx-restro.conf /etc/nginx/sites-available/restro && sudo ln -sf /etc/nginx/sites-available/restro /etc/nginx/sites-enabled/restro"
echo "4. Run: sudo nginx -t && sudo systemctl reload nginx && sudo certbot --nginx"
