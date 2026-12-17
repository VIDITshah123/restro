#!/usr/bin/env bash
# Automated & manual EC2 update script for Yummy Bites Cafe + Demo Cafe.
# Preserves server/.env.* and server/data/*.db (both gitignored).
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/restro}"
cd "$APP_DIR"

echo "=== Pulling latest code from origin/main ==="
git fetch origin main
git reset --hard origin/main

echo "=== Updating Node backend dependencies ==="
cd "$APP_DIR/server"
npm ci --omit=dev

echo "=== Updating Python AI dependencies ==="
cd "$APP_DIR/ai-service"
if [ ! -d "venv" ]; then
  python3 -m venv venv
fi
./venv/bin/pip install -r requirements.txt

echo "=== Reloading PM2 apps (Yummy Bites Cafe + Demo Cafe) ==="
cd "$APP_DIR"
pm2 startOrReload "$APP_DIR/deploy/ec2/ecosystem.config.cjs" --update-env
pm2 save

echo "=== Waiting for services to boot ==="
sleep 6
pm2 status

echo "=== Verifying health endpoints ==="
curl -fsS -H "X-Forwarded-Proto: https" http://127.0.0.1:3001/api/health
echo ""
curl -fsS -H "X-Forwarded-Proto: https" http://127.0.0.1:3002/api/health
echo ""
curl -fsS http://127.0.0.1:5001/api/ai/health
echo ""
curl -fsS http://127.0.0.1:5002/api/ai/health
echo ""
echo "=== EC2 update complete ==="
