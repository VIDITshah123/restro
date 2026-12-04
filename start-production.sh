#!/bin/sh
set -e

PORT_NUM="${PORT:-3000}"

# Wait for Node server + Turso pull/migrations to initialize restaurant.db before launching Python AI
(
  i=0
  while [ "$i" -lt 45 ]; do
    if [ -f "/app/server/data/restaurant.db" ] && node -e "fetch('http://127.0.0.1:${PORT_NUM}/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
      break
    fi
    i=$((i + 1))
    sleep 1
  done
  echo "[start-production] Starting Python AI service on 127.0.0.1:5000..."
  cd /app/ai-service
  exec /app/ai-service/venv/bin/python app.py
) &

echo "[start-production] Starting Node API + Socket.IO server on port ${PORT_NUM}..."
cd /app/server
exec node index.js
