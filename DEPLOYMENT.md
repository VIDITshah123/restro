# Deploying Yummy Bites Cafe & Demo Cafe (Netlify + Amazon EC2 + Turso)

Both restaurants run cleanly from the **exact same `main` branch** (Option 1: Config & Super Admin isolation) with completely separate databases, separate URLs, and separate backend/AI processes.

| Store | Netlify Frontend Site | EC2 API + AI Ports | Turso Database |
| :--- | :--- | :--- | :--- |
| **Yummy Bites Cafe** | `https://<yummy-site>.netlify.app` | Node `:3001` + Python `:5001` (`yummy-bites-cafe.db`) | `yummy-bites-cafe` |
| **Demo Cafe** | `https://<demo-site>.netlify.app` | Node `:3002` + Python `:5002` (`demo-cafe.db`) | `demo-cafe` |

---

## Step 1 — Create Two Separate Turso Databases

Install Turso CLI (`curl -sSfL https://get.tur.so/install.sh | bash`), sign in (`turso auth login`), and run:

```bash
# Database 1: Yummy Bites Cafe
turso db create yummy-bites-cafe
turso db show yummy-bites-cafe --url
turso db tokens create yummy-bites-cafe

# Database 2: Demo Cafe
turso db create demo-cafe
turso db show demo-cafe --url
turso db tokens create demo-cafe
```

> Save both `libsql://...` URLs and JWT auth tokens. On first boot, each backend hydrates from Turso if populated, or auto-seeds schema, Admin + Super Admin logins, sample tables/menu, and pushes the initial snapshot to Turso.

---

## Step 2 — Amazon EC2 Backend + Python AI Server

1. Launch an Ubuntu **22.04 / 24.04** EC2 instance (allow inbound ports **22**, **80**, and **443** in EC2 Security Group).
2. SSH into EC2, clone this repository, and run the bootstrap script:
   ```bash
   git clone https://github.com/VIDITshah123/restro.git ~/restro
   cd ~/restro
   chmod +x deploy/ec2/bootstrap-ec2.sh
   ./deploy/ec2/bootstrap-ec2.sh
   ```
3. Create the two isolated environment files (`server/.env.yummy-bites` & `server/.env.demo-cafe`) from `deploy/env-templates/`:
   - Generate strong secrets with `openssl rand -hex 32`.
   - Set `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `CORS_ORIGINS`, and `FRONTEND_URL` for each restaurant.
4. Start all 4 processes (`yummy-bites-api`, `yummy-bites-ai`, `demo-cafe-api`, `demo-cafe-ai`) via PM2:
   ```bash
   pm2 start ~/restro/deploy/ec2/ecosystem.config.cjs
   pm2 save
   pm2 startup
   ```
5. Enable HTTPS with Nginx + Certbot (browsers block `https://*.netlify.app` calling plain `http://` backends):
   - Point two subdomains (e.g. `api-yummy.<domain>` and `api-demo.<domain>`, or free `api-yummy.<EC2_IP>.sslip.io` / `api-demo.<EC2_IP>.sslip.io` / DuckDNS) to your EC2 public IP.
   - Update `server_name` in `deploy/ec2/nginx-restro.conf`, copy to `/etc/nginx/sites-available/restro`, symlink to `sites-enabled`, then run:
     ```bash
     sudo nginx -t && sudo systemctl reload nginx
     sudo certbot --nginx -d api-yummy.<domain> -d api-demo.<domain>
     ```
   - Verify `/api/health` on both URLs (`turso.enabled: true`, `turso.mode: "turso-hybrid"`).

---

## Step 3 — Deploy Two Separate Netlify Frontends

Create **two separate Netlify projects** connected to this same GitHub repo (`main` branch; `netlify.toml` sets `base = "client"`, `command = "npm run build"`, `publish = "dist"`, and SPA redirects):

1. **Netlify Site 1 (`Yummy Bites Cafe`):**
   - Environment variable: `VITE_API_URL=https://api-yummy.<domain>`
   - (Optional) `VITE_GOOGLE_CLIENT_ID=...`
2. **Netlify Site 2 (`Demo Cafe`):**
   - Environment variable: `VITE_API_URL=https://api-demo.<domain>`
   - (Optional) `VITE_GOOGLE_CLIENT_ID=...`

Update each EC2 `.env` (`CORS_ORIGINS` and `FRONTEND_URL`) to match its exact Netlify HTTPS URL, then run `pm2 restart yummy-bites-api demo-cafe-api`.

---

## Updating Both Stores Later

Push updates to `main`, then:
- **Netlify** auto-builds and redeploys both frontend sites cleanly.
- **Amazon EC2**:
  ```bash
  cd ~/restro && git pull origin main
  cd server && npm ci --omit=dev
  cd ../ai-service && ./venv/bin/pip install -r requirements.txt
  pm2 restart all
  ```
