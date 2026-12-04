# Free-Tier Production Deployment Guide (Turso + Koyeb / Oracle Cloud + Netlify)

This setup deploys the entire application (**React/Vite Frontend**, **Node.js + Socket.IO API**, **Python AI Service**, and **SQLite/Turso Database**) completely on **free tiers**, without Render's 15-minute idle spin-down timeout.

---

## Architecture Overview

| Layer | Free Service | Purpose | Idle / Sleep Behavior |
| :--- | :--- | :--- | :--- |
| **Database** | **Turso** (Starter Free) | Cloud libSQL/SQLite persistence (`9 GB`, `500M` reads/mo, `25M` writes/mo) | **Never sleeps** |
| **Backend + AI** | **Koyeb** (Free Web Service) *or* **Oracle Cloud Always Free** | Runs unified `Dockerfile` (`server` + `ai-service` in 1 container) | **Koyeb:** stays awake while any Socket.IO client is connected (1 hr idle timeout vs Render's 15m). **Oracle Cloud:** **24/7 never sleeps** |
| **Frontend** | **Netlify** (Free Starter) | Hosts Vite React SPA (`client/dist`) with `netlify.toml` + `_redirects` | **Never sleeps** (global CDN) |

---

## Step 1: Create Your Free Database on Turso

1. Sign up at [turso.tech](https://turso.tech) (no credit card needed on Starter).
2. Install the Turso CLI or use the web dashboard:
   ```bash
   turso auth login
   turso db create restro-prod
   turso db show restro-prod --url
   turso db tokens create restro-prod
   ```
3. Save both values cleanly:
   - `TURSO_DATABASE_URL` (`libsql://restro-prod-<org>.turso.io`)
   - `TURSO_AUTH_TOKEN`

> **How sync works:** On backend startup, `server/db/tursoSync.js` pulls existing tables & rows from Turso into local SQLite before accepting traffic (`db.initDatabase()`), runs any pending migrations (`001`–`018`), and pushes only modified tables incrementally (`1.5s` debounce after mutations + `60s` safety interval + clean flush on `SIGTERM`). Both Node and Python AI share the fast local SQLite file inside the same container.

---

## Step 2: Deploy Unified Backend (Node + Python AI) Without Render's 15-Min Sleep

Both **Koyeb** and **Oracle Cloud** use the root [`Dockerfile`](./Dockerfile) and [`start-production.sh`](./start-production.sh), which run **both** the Node/Socket.IO server (`$PORT`) and Python Flask AI (`127.0.0.1:5000`) inside a single container.

### Option A (Fastest PaaS, No Card Required): Koyeb Free Tier
1. Push your repository to GitHub (`main` branch).
2. Log in to [app.koyeb.com](https://app.koyeb.com) -> **Create Service** -> **GitHub**.
3. Select your repository and branch (`main`):
   - **Builder:** Select **Dockerfile** (uses root `./Dockerfile`).
   - **Instance:** **Free (`0.1 / 1 vCPU, 512 MB RAM`)**.
   - **Port & Health Check:** Port **`3000`** (or match `PORT`), HTTP health check path **`/api/health`**.
4. Add Environment Variables (leave `CORS_ORIGINS` / `CLIENT_URL` as placeholder first, update right after Netlify deploy in Step 3):
   - `NODE_ENV` = `production`
   - `PORT` = `3000`
   - `JWT_SECRET` = *(generate a strong random 32+ character string)*
   - `TURSO_DATABASE_URL` = *(from Step 1)*
   - `TURSO_AUTH_TOKEN` = *(from Step 1)*
   - `CORS_ORIGINS` = `https://your-site.netlify.app` *(update right after Step 3)*
   - `CLIENT_URL` = `https://your-site.netlify.app` *(used to generate Table QR links)*
   - `SUPER_ADMIN_EMAIL` = `superadmin@yourdomain.com`
   - `SUPER_ADMIN_PASSWORD` = *(your strong Super Admin password)*
   - `AI_SERVICE_URL` = `http://127.0.0.1:5000`
   - `FORCE_HTTPS` = `true`
5. Click **Deploy** and copy your live backend URL (e.g. `https://restro-api-xxxx.koyeb.app`).
   - Confirm `https://restro-api-xxxx.koyeb.app/api/health` returns `{"status":"ok", ...}`.

> **Why Koyeb beats Render here:** Active WebSocket (`Socket.IO`) connections from an open Admin, Waiter, or KDS tab keep Koyeb's instance awake continuously (1-hour zero-connection scale-to-zero vs Render's 15-minute HTTP timeout).

### Option B (True 24/7 Never-Sleeps Forever): Oracle Cloud Always Free VM
If you want **0% sleep ever** (even with zero open tabs overnight):
1. Create an **Always Free** Ubuntu ARM/AMD VM on Oracle Cloud (`VM.Standard.A1.Flex` or `VM.Standard.E2.1.Micro`) and open ports `80` / `443` in your VCN Security List.
2. On the VM, install Docker & Caddy (automatic HTTPS reverse proxy with WebSocket support):
   ```bash
   git clone <your-repo-url> restro && cd restro
   cp server/.env.example server/.env
   # Edit server/.env with your Turso, JWT_SECRET, CORS_ORIGINS, CLIENT_URL & SUPER_ADMIN credentials
   docker build -t restro-backend .
   docker run -d --name restro-backend --restart unless-stopped --env-file server/.env -p 127.0.0.1:3000:3000 restro-backend
   ```
3. Point a free subdomain (e.g. DuckDNS or Cloudflare DNS) to the VM IP with Caddy:
   ```caddyfile
   api.yourdomain.com {
     reverse_proxy 127.0.0.1:3000
   }
   ```

---

## Step 3: Deploy Frontend on Netlify (Free Tier)

The root [`netlify.toml`](./netlify.toml) and [`client/public/_redirects`](./client/public/_redirects) are preconfigured.

1. Log in to [app.netlify.com](https://app.netlify.com) -> **Add new site** -> **Import an existing project** -> choose GitHub.
2. Verify build settings (auto-read from `netlify.toml`):
   - **Base directory:** `client`
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
3. Under **Environment variables**, add:
   - `VITE_API_URL` = `https://your-backend-url` *(your Step 2 HTTPS URL, no trailing slash)*
   - *(Optional)* `VITE_GOOGLE_CLIENT_ID` = *(if using Google Sign-In)*
4. Deploy the site and copy your live Netlify URL (e.g. `https://yummy-bites-pos.netlify.app`).

---

## Step 4: Final Wire-Up & First Login Verification

1. Go back to your Backend (Koyeb / VM `.env`) and set:
   - `CORS_ORIGINS=https://yummy-bites-pos.netlify.app`
   - `CLIENT_URL=https://yummy-bites-pos.netlify.app`
   *(If using a custom domain later, include both comma-separated: `https://pos.domain.com,https://yummy-bites-pos.netlify.app`)*
2. Redeploy/restart the backend once so the new CORS & QR URL env vars take effect.
3. Verify your deployment:
   - Open `https://your-site.netlify.app/super-admin/login` and log in with `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD`.
   - Set per-store **Quotas** (Tables, KDS, Staff, Waiters, Menu items) and **Features** (QR Menu, KDS, Waiter Portal, etc.), or configure **Store Settings & Taxes**.
   - Click **Open Store Admin POS ->** to verify real-time Socket.IO updates, create a test table (confirm its QR URL points to your Netlify domain `/menu/<slug>`), and verify Turso sync via `https://your-backend-url/api/health`.
