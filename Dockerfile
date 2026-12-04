FROM node:20-bookworm-slim

ENV NODE_ENV=production \
    PYTHONUNBUFFERED=1 \
    PORT=3000

WORKDIR /app

# Install Python 3 runtime + build tools for native SQLite addon, then clean up apt cache
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 \
      python3-pip \
      python3-venv \
      build-essential \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Node backend dependencies
COPY server/package*.json ./server/
RUN cd /app/server && npm ci --omit=dev

# Install Python AI service dependencies
COPY ai-service/requirements.txt ./ai-service/
RUN python3 -m venv /app/ai-service/venv \
    && /app/ai-service/venv/bin/pip install --no-cache-dir --upgrade pip \
    && /app/ai-service/venv/bin/pip install --no-cache-dir -r /app/ai-service/requirements.txt

# Copy backend + AI source code (frontend is hosted separately on Netlify)
COPY server ./server
COPY ai-service ./ai-service
COPY start-production.sh ./start-production.sh

RUN mkdir -p /app/server/data \
    && sed -i 's/\r$//' /app/start-production.sh \
    && chmod +x /app/start-production.sh

EXPOSE 3000

CMD ["/app/start-production.sh"]
