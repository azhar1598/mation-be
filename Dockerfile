FROM node:22-bookworm-slim

WORKDIR /app

# System Chromium + fonts (Arabic) + Playwright OS deps
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    chromium \
    fonts-noto-core \
    fonts-noto-ui-core \
    fonts-freefont-ttf \
    ca-certificates \
    libnss3 \
    libnspr4 \
    libatk1.0-0 \
    libatk-bridge2.0-0 \
    libcups2 \
    libdrm2 \
    libxkbcommon0 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxrandr2 \
    libgbm1 \
    libasound2 \
    libpango-1.0-0 \
    libcairo2 \
  && rm -rf /var/lib/apt/lists/* \
  && test -x /usr/bin/chromium \
  && /usr/bin/chromium --version

ENV NOR_QURAN_CHROME_PATH=/usr/bin/chromium
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

COPY package.json pnpm-lock.yaml ./
# Pin pnpm 9.x — pnpm 12 ignores package.json onlyBuiltDependencies (ERR_PNPM_IGNORED_BUILDS).
# Install with devDependencies so `tsc` is available for the build step.
RUN corepack enable \
  && corepack prepare pnpm@9.15.9 --activate \
  && pnpm install --frozen-lockfile --prod=false \
  && pnpm exec playwright install chromium

COPY . .
RUN pnpm run build

ENV NODE_ENV=production
EXPOSE 5056
CMD ["node", "dist/server.js"]
