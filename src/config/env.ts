import dotenv from "dotenv";

dotenv.config();

const defaultPublicSite = process.env.FRONTEND_URL || "http://localhost:3000";
const defaultAdminHub = process.env.ADMIN_HUB_URL || "http://localhost:3001";

function corsOriginList(): string[] {
  const fromEnv = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const base = [defaultPublicSite, defaultAdminHub].map((u) =>
    u.replace(/\/$/, ""),
  );
  return [...new Set([...base, ...fromEnv])];
}

const defaultPort = Number(process.env.PORT || 5056);

export const env = {
  port: defaultPort,
  frontendUrl: defaultPublicSite,
  /** Single admin-hub origin (PodVerdict, Duo, Nor.Quran.313 operate from here). */
  adminHubUrl: defaultAdminHub,
  corsOrigins: corsOriginList(),
  supabaseUrl: process.env.SUPABASE_URL || "",
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  /** YouTube Data API v3 — admin podcast discover (optional; yt-dlp fallback) */
  youtubeApiKey: process.env.YOUTUBE_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.8-flash",
  rateLimitSecret:
    process.env.PODVERDICT_RATE_LIMIT_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "admin-hub-development",
  adminSecret: process.env.PODVERDICT_ADMIN_SECRET || "",
  publicSiteUrl:
    process.env.PODVERDICT_PUBLIC_SITE_URL ||
    process.env.FRONTEND_URL ||
    "http://localhost:3000",
  /** Multi-platform posting via https://www.ayrshare.com (connect X, LinkedIn, IG, etc.) */
  ayrshareApiKey: process.env.AYRSHARE_API_KEY || "",
  /** Optional n8n / Make / Zapier webhook for custom automations */
  socialWebhookUrl: process.env.PODVERDICT_SOCIAL_WEBHOOK_URL || "",
  metaAppId: process.env.META_APP_ID || "",
  metaAppSecret: process.env.META_APP_SECRET || "",
  metaOAuthRedirectUri:
    process.env.META_OAUTH_REDIRECT_URI ||
    `http://localhost:${defaultPort}/api/oauth/meta/callback`,
  norQuranMetaAppId: process.env.NOR_QURAN_META_APP_ID?.trim() || "",
  norQuranMetaAppSecret: process.env.NOR_QURAN_META_APP_SECRET?.trim() || "",
  norQuranMetaConfigId: process.env.NOR_QURAN_META_CONFIG_ID?.trim() || "",
  norQuranMetaRedirectUri:
    process.env.NOR_QURAN_META_REDIRECT_URI?.trim() ||
    `http://localhost:${defaultPort}/api/oauth/nor-hedayah/meta/callback`,
  norQuranInstagramUsername:
    process.env.NOR_QURAN_INSTAGRAM_USERNAME?.trim().replace(/^@/, "").toLowerCase() ||
    "nor.quran.313",
  norQuranInstagramAccessToken: process.env.NOR_QURAN_INSTAGRAM_ACCESS_TOKEN?.trim() || "",
  linkedinClientId: process.env.LINKEDIN_CLIENT_ID || "",
  linkedinClientSecret: process.env.LINKEDIN_CLIENT_SECRET || "",
  linkedinOAuthRedirectUri:
    process.env.LINKEDIN_OAUTH_REDIRECT_URI ||
    `http://localhost:${defaultPort}/api/oauth/linkedin/callback`,
  /** Optional loopable MP3/M4A for subtle under-bed when mixBed is true */
  clipBedAudioPath: process.env.PODVERDICT_CLIP_BED_AUDIO || "",
  /** Folder of royalty-free beds (default: backend/assets/clip-beds) */
  clipBedsDir: process.env.PODVERDICT_CLIP_BEDS_DIR || "",
  /** Path to Netscape-format cookies.txt for yt-dlp (YouTube bot bypass) */
  ytDlpCookiesPath: process.env.PODVERDICT_YT_DLP_COOKIES || "",
  /** e.g. chrome, safari, firefox — or chrome:Default */
  ytDlpCookiesFromBrowser:
    process.env.PODVERDICT_YT_DLP_COOKIES_FROM_BROWSER || "",
  /** Optional — Pixabay music search proxy (royalty-free bed imports) */
  pixabayMusicApiKey: process.env.PODVERDICT_PIXABAY_MUSIC_API_KEY || "",
};
