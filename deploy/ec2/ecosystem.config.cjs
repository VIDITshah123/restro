const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

module.exports = {
  apps: [
    // ── 1. Yummy Bites Cafe ─────────────────────────────────────────────────
    {
      name: 'yummy-bites-api',
      cwd: path.join(ROOT, 'server'),
      script: 'index.js',
      instances: 1,
      autorestart: true,
      max_memory_restart: '400M',
      env: {
        NODE_ENV: 'production',
        ENV_FILE: path.join(ROOT, 'server', '.env.yummy-bites')
      }
    },
    {
      name: 'yummy-bites-ai',
      cwd: path.join(ROOT, 'ai-service'),
      script: path.join(ROOT, 'ai-service', 'venv', 'bin', 'gunicorn'),
      args: '-w 2 -b 127.0.0.1:5001 --timeout 60 app:app',
      interpreter: 'none',
      autorestart: true,
      max_memory_restart: '400M',
      env: {
        PORT: '5001',
        ENV_FILE: path.join(ROOT, 'server', '.env.yummy-bites')
      }
    },

    // ── 2. Demo Cafe ────────────────────────────────────────────────────────
    {
      name: 'demo-cafe-api',
      cwd: path.join(ROOT, 'server'),
      script: 'index.js',
      instances: 1,
      autorestart: true,
      max_memory_restart: '400M',
      env: {
        NODE_ENV: 'production',
        ENV_FILE: path.join(ROOT, 'server', '.env.demo-cafe')
      }
    },
    {
      name: 'demo-cafe-ai',
      cwd: path.join(ROOT, 'ai-service'),
      script: path.join(ROOT, 'ai-service', 'venv', 'bin', 'gunicorn'),
      args: '-w 2 -b 127.0.0.1:5002 --timeout 60 app:app',
      interpreter: 'none',
      autorestart: true,
      max_memory_restart: '400M',
      env: {
        PORT: '5002',
        ENV_FILE: path.join(ROOT, 'server', '.env.demo-cafe')
      }
    }
  ]
};
