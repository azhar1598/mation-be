FROM node:20-bookworm-slim

WORKDIR /app

# Chromium for Playwright card rendering + fonts for Arabic text
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    chromium \
    fonts-noto-core \
    fonts-noto-ui-core \
    fonts-freefont-ttf \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NOR_QURAN_CHROME_PATH=/usr/bin/chromium
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV NODE_ENV=production

COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile

COPY . .
RUN pnpm run build

EXPOSE 5056
CMD ["node", "dist/server.js"]
