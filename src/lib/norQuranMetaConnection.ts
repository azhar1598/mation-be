import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

import { env } from "../config/env.js";
import {
  exchangeCodeForToken,
  exchangeLongLivedUserToken,
  findPageForInstagram,
} from "./metaGraph.js";

export const NOR_QURAN_META_PATH = "/api/oauth/nor-hedayah/meta";
export const NOR_QURAN_META_COOKIE = "nor_quran_meta_browser";
export const OAUTH_WINDOW = 10 * 60 * 1000;

export function norQuranMetaRedirect() {
  if (env.norQuranInstagramAccessToken) return null;
  if (!env.norQuranMetaAppId || !env.norQuranMetaConfigId || !env.norQuranMetaAppSecret) return null;
  try {
    const url = new URL(env.norQuranMetaRedirectUri);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) return null;
    if (url.pathname !== `${NOR_QURAN_META_PATH}/callback` ||
      url.search || url.hash || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

type Purpose = "launch" | "callback";

function signature(body: string, purpose: Purpose, browser: string) {
  return createHmac("sha256", env.norQuranMetaAppSecret)
    .update(JSON.stringify(["nor-quran-meta", purpose, browser, body]))
    .digest();
}

export function issueNorQuranOAuthTicket(purpose: Purpose, browser = "") {
  const body = `${Date.now()}-${randomBytes(24).toString("base64url")}`;
  return `${body}.${signature(body, purpose, browser).toString("base64url")}`;
}

export function verifyNorQuranOAuthTicket(ticket: string, purpose: Purpose, browser = "") {
  if (!env.norQuranMetaAppSecret || (purpose === "callback" && !browser)) return false;
  const match = /^(\d{13}-[A-Za-z0-9_-]{32})\.([A-Za-z0-9_-]{43})$/.exec(ticket);
  if (!match) return false;
  const [, body, encoded] = match;
  const age = Date.now() - Number(body.slice(0, 13));
  if (age < 0 || age > (purpose === "launch" ? 60_000 : OAUTH_WINDOW)) return false;
  return timingSafeEqual(Buffer.from(encoded, "base64url"), signature(body, purpose, browser));
}

export function createNorQuranMetaDialog(redirect: URL, state: string) {
  const dialog = new URL("https://www.facebook.com/v21.0/dialog/oauth");
  dialog.search = new URLSearchParams({
    client_id: env.norQuranMetaAppId,
    config_id: env.norQuranMetaConfigId,
    redirect_uri: redirect.href,
    response_type: "code",
    override_default_response_type: "true",
    state,
  }).toString();
  return dialog.href;
}

function connectionsTable() {
  const url = process.env.PODVERDICT_SUPABASE_URL || env.supabaseUrl;
  if (!url || !env.supabaseServiceRoleKey) throw new Error("Database not configured.");
  return createClient(url, env.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).from("nor_quran_meta_connection");
}

export async function getNorQuranMetaConnection() {
  const { data, error } = await connectionsTable()
    .select("page_name, ig_username, connected_at")
    .eq("id", "default")
    .maybeSingle();
  if (error) throw error;
  return data ? {
    pageName: String(data.page_name),
    igUsername: String(data.ig_username),
    connectedAt: String(data.connected_at),
  } : null;
}

export async function getNorQuranOAuthPublishingCredential() {
  const { data, error } = await connectionsTable()
    .select("ig_user_id, ig_username, page_access_token")
    .eq("id", "default")
    .maybeSingle();
  if (error) throw error;
  if (!data || typeof data.ig_user_id !== "string" || !/^\d+$/.test(data.ig_user_id) ||
    typeof data.ig_username !== "string" || data.ig_username.toLowerCase() !== env.norQuranInstagramUsername ||
    !data.page_access_token) return null;
  return { accountId: data.ig_user_id, accessToken: String(data.page_access_token) };
}

export async function completeNorQuranMetaOAuth(code: string, redirect: URL) {
  const { norQuranMetaAppId: id, norQuranMetaAppSecret: secret } = env;
  const short = await exchangeCodeForToken(code, redirect.href, id, secret);
  const long = await exchangeLongLivedUserToken(short.access_token, id, secret);
  const match = await findPageForInstagram(long.access_token, env.norQuranInstagramUsername);
  if (!match) return false;

  const { page, instagram } = match;
  const { error } = await connectionsTable().upsert({
    id: "default",
    page_id: page.id,
    page_name: page.name,
    page_access_token: page.access_token,
    ig_user_id: instagram.id,
    ig_username: instagram.username,
    connected_at: new Date().toISOString(),
  });
  if (error) throw error;
  return true;
}

export async function deleteNorQuranMetaConnection() {
  const { error } = await connectionsTable().delete().eq("id", "default");
  if (error) throw error;
}
