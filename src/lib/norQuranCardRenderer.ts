import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

import { env } from "../config/env.js";

const CHROME_CANDIDATES = [
  process.env.NOR_QURAN_CHROME_PATH?.trim() || "",
  process.env.CHROME_PATH?.trim() || "",
  process.env.PUPPETEER_EXECUTABLE_PATH?.trim() || "",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/lib/chromium/chromium",
].filter(Boolean);

function which(bin: string): string | null {
  try {
    const out = execFileSync("which", [bin], { encoding: "utf8" }).trim();
    return out && existsSync(out) ? out : null;
  } catch {
    return null;
  }
}

/** Resolve a Chrome/Chromium binary for card screenshots. */
export function resolveChromePath(): string {
  for (const candidate of CHROME_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  for (const bin of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"]) {
    const found = which(bin);
    if (found) return found;
  }
  try {
    const bundled = chromium.executablePath();
    if (bundled && existsSync(bundled)) return bundled;
  } catch {
    // Playwright browsers not installed in this environment.
  }
  throw new Error(
    "Chrome/Chromium not found. Redeploy with Dockerfile/nixpacks (installs Chromium), or set NOR_QURAN_CHROME_PATH.",
  );
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildCardHtml(input: {
  arabicText: string;
  translationText: string;
  reference: string;
  handle: string;
}): string {
  const totalChars = input.arabicText.length + input.translationText.length;
  const density =
    totalChars > 320 ? "compact" : totalChars > 190 ? "medium" : "regular";

  const arSize =
    density === "compact" ? 44 : density === "medium" ? 50 : 56;
  const enSize =
    density === "compact" ? 30 : density === "medium" ? 34 : 38;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;1,6..72,400&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1080px;
      height: 1920px;
      overflow: hidden;
      background: #f6f1e6;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      position: relative;
      width: 1080px;
      height: 1920px;
      display: grid;
      grid-template-rows: auto 1fr auto;
      padding: 132px 104px 120px;
      background:
        radial-gradient(circle at 50% 18%, rgba(201, 169, 98, 0.14), transparent 55%),
        radial-gradient(circle at 50% 88%, rgba(31, 84, 61, 0.08), transparent 52%),
        linear-gradient(180deg, #faf6ec 0%, #f3ecdc 100%);
      color: #17271f;
    }
    .frame {
      position: absolute;
      inset: 44px;
      border: 1.5px solid rgba(31, 84, 61, 0.18);
      border-radius: 24px;
      pointer-events: none;
    }
    .frame::after {
      content: "";
      position: absolute;
      inset: 12px;
      border: 1px solid rgba(182, 146, 74, 0.28);
      border-radius: 16px;
    }
    .top {
      display: grid;
      justify-items: center;
      gap: 20px;
      padding-top: 24px;
    }
    .bismillah {
      font-family: "Amiri", serif;
      font-size: 46px;
      font-weight: 400;
      line-height: 1.4;
      color: #7d6230;
      direction: rtl;
      unicode-bidi: isolate;
    }
    .ornament {
      width: 44px;
      height: 44px;
      color: #9e7c38;
      opacity: 0.85;
    }
    .rule {
      width: 112px;
      height: 1.5px;
      background: linear-gradient(90deg, transparent, rgba(158, 124, 56, 0.55), transparent);
    }
    .verse {
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      gap: 54px;
      text-align: center;
      overflow: hidden;
      padding: 20px 12px;
    }
    .arabic {
      font-family: "Amiri", serif;
      font-size: ${arSize}px;
      line-height: 2.18;
      word-spacing: 0.08em;
      color: #163326;
      direction: rtl;
      unicode-bidi: isolate;
      max-width: 100%;
    }
    .translation {
      font-family: "Newsreader", Georgia, serif;
      font-size: ${enSize}px;
      line-height: 1.62;
      color: #2d3f35;
      max-width: 820px;
    }
    .reference {
      font-family: "Plus Jakarta Sans", sans-serif;
      font-size: 24px;
      font-weight: 600;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #7d6230;
    }
    .bottom {
      display: grid;
      justify-items: center;
      padding-bottom: 16px;
    }
    .handle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 15px 34px;
      border-radius: 999px;
      background: rgba(31, 84, 61, 0.07);
      box-shadow: inset 0 0 0 1.5px rgba(31, 84, 61, 0.22);
      font-family: "Plus Jakarta Sans", sans-serif;
      font-size: 26px;
      font-weight: 600;
      letter-spacing: 0.02em;
      color: #1d4a36;
      line-height: 1;
    }
  </style>
</head>
<body>
  <article class="card">
    <div class="frame"></div>
    <header class="top">
      <p class="bismillah" lang="ar" dir="rtl">بِسْمِ ٱللَّٰهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</p>
      <div class="rule"></div>
    </header>
    <main class="verse" id="verse">
      <p class="arabic" id="arabic">${escapeHtml(input.arabicText)}</p>
      <p class="translation" id="translation">“${escapeHtml(input.translationText)}”</p>
      <p class="reference">${escapeHtml(input.reference)}</p>
    </main>
    <footer class="bottom">
      <p class="handle">${escapeHtml(input.handle)}</p>
    </footer>
  </article>
  <script>
    window.fitVerse = () => {
      const verse = document.getElementById("verse");
      const ar = document.getElementById("arabic");
      const en = document.getElementById("translation");
      let arPx = parseFloat(getComputedStyle(ar).fontSize);
      let enPx = parseFloat(getComputedStyle(en).fontSize);
      for (let i = 0; i < 14 && verse.scrollHeight > verse.clientHeight + 2; i++) {
        arPx = Math.max(26, arPx * 0.92);
        enPx = Math.max(20, enPx * 0.92);
        ar.style.fontSize = arPx + "px";
        en.style.fontSize = enPx + "px";
      }
    };
  </script>
</body>
</html>`;
}

export async function renderNorQuranCardJpeg(input: {
  arabicText: string;
  translationText: string;
  reference: string;
  handle?: string;
}): Promise<Buffer> {
  const executablePath = resolveChromePath();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--font-render-hinting=none",
    ],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 1920 },
      deviceScaleFactor: 1,
    });
    const html = buildCardHtml({
      arabicText: input.arabicText,
      translationText: input.translationText,
      reference: input.reference,
      handle: input.handle ?? `@${env.norQuranInstagramUsername}`,
    });
    await page.setContent(html, { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      await document.fonts.ready;
      (window as unknown as { fitVerse?: () => void }).fitVerse?.();
    });
    const buffer = await page.screenshot({
      type: "jpeg",
      quality: 92,
      fullPage: false,
    });
    return Buffer.from(buffer);
  } finally {
    await browser.close();
  }
}
