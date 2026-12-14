import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createServiceSupabase } from "./supabaseClient.js";

import { env } from "../config/env.js";
import { checkNorQuranInstagramToken, type MetaHost } from "./norQuranInstagramToken.js";
import { getNorQuranOAuthPublishingCredential } from "./norQuranMetaConnection.js";
import { renderNorQuranReel } from "./norQuranReel.js";

const BUCKET = "nor-quran-instagram";
const REEL_BUCKET = "nor-quran-instagram-reels";
const LINK_SECONDS = 3600;
export const MAX_IMAGE_BYTES = 8_000_000;
const MAX_REEL_BYTES = 16_000_000;
const MAX_PREVIEW_BYTES = 10_000_000;
export const INSTAGRAM_MUSIC_CURSOR = /^[A-Za-z0-9_+=/.-]{1,512}$/;
const PREVIEW_TYPES = new Map([
  ["video/mp4", "audio/mp4"], ["audio/mp4", "audio/mp4"], ["audio/mpeg", "audio/mpeg"],
  ["audio/aac", "audio/aac"], ["audio/ogg", "audio/ogg"], ["audio/webm", "audio/webm"],
]);

export class InstagramPublishError extends Error {
  constructor(message: string, public readonly status = 502, public readonly canStartOver = false) {
    super(message);
  }
}

type Credential = { host: MetaHost; accountId: string; accessToken: string };
type Ticket = Pick<Credential, "host" | "accountId"> & {
  containerId: string;
  object: string;
  expires: number;
  hasMusic?: boolean;
};

async function credential(): Promise<Credential> {
  if (env.norQuranInstagramAccessToken) {
    const result = await checkNorQuranInstagramToken();
    if (result.kind === "connected") {
      return {
        host: result.source === "facebook-business" ? "graph.facebook.com" : "graph.instagram.com",
        accountId: result.accountId,
        accessToken: env.norQuranInstagramAccessToken,
      };
    }
    if (result.kind === "dns-failure") {
      throw new InstagramPublishError(`The backend cannot reach ${result.host}. Check its DNS or VPN settings.`);
    }
    if (result.kind === "invalid" || result.kind === "wrong-account") {
      throw new InstagramPublishError("Verify the token for this Instagram account in Connections first.", 409);
    }
    throw new InstagramPublishError("Could not verify the Instagram connection. Check Connections and retry.");
  }
  const saved = await getNorQuranOAuthPublishingCredential().catch(() => null);
  if (saved) return { ...saved, host: "graph.facebook.com" };
  throw new InstagramPublishError("Connect this Instagram account in Connections before publishing.", 409);
}

function storage() {
  const url = process.env.PODVERDICT_SUPABASE_URL || env.supabaseUrl;
  if (!url || !env.supabaseServiceRoleKey) {
    throw new InstagramPublishError("Configure Supabase Storage on the backend to publish from Studio.", 503);
  }
  return createServiceSupabase(url, env.supabaseServiceRoleKey).storage;
}

async function stagingBucket(reel: boolean) {
  const name = reel ? REEL_BUCKET : BUCKET;
  const client = storage();
  let bucket = await client.getBucket(name);
  if (bucket.error?.statusCode === "404" || bucket.error?.status === 404) {
    const created = await client.createBucket(name, {
      public: false,
      allowedMimeTypes: [reel ? "video/mp4" : "image/jpeg"],
      fileSizeLimit: reel ? MAX_REEL_BYTES : MAX_IMAGE_BYTES,
    });
    // Another request may have created it at the same time.
    bucket = await client.getBucket(name);
    if (created.error && bucket.error) {
      throw new InstagramPublishError("Could not create the private Instagram staging bucket in Supabase.", 503);
    }
  }
  if (!bucket.data || bucket.error || bucket.data.public) {
    throw new InstagramPublishError("The Instagram staging bucket must be private and accessible to the backend.", 503);
  }
  return client.from(name);
}

function signature(body: string) {
  return createHmac("sha256", env.adminSecret).update(`nor-quran-instagram-publish:${body}`).digest("hex");
}

function encodeTicket(data: Ticket) {
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${body}.${signature(body)}`;
}

function decodeTicket(ticket: string): Ticket {
  const [body, digest, extra] = ticket.split(".");
  if (!body || !digest || extra !== undefined || !/^[a-f0-9]{64}$/.test(digest) ||
    !timingSafeEqual(Buffer.from(signature(body), "hex"), Buffer.from(digest, "hex"))) {
    throw new InstagramPublishError("This publish session is invalid. Check Instagram before starting again.", 400, true);
  }
  const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Ticket;
  if (Date.now() > data.expires) {
    throw new InstagramPublishError("This publish session expired. Check Instagram before starting again.", 409, true);
  }
  return data;
}

async function graph<T>(auth: Credential, path: string, payload?: Record<string, string | boolean>) {
  let response: Response;
  let data: T & {
    error?: { code?: number; error_subcode?: number; message?: string; error_user_msg?: string };
  };
  try {
    response = await fetch(`https://${auth.host}/v23.0/${path}`, {
      method: payload ? "POST" : "GET",
      headers: { Authorization: `Bearer ${auth.accessToken}`, "Content-Type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(12_000),
      redirect: "error",
    });
    data = await response.json() as typeof data;
  } catch {
    throw new InstagramPublishError("Could not confirm the response from Meta. Check Instagram or retry this same publish session.");
  }
  const code = data?.error?.code;
  if (code === 10 || code === 190 || code === 200) {
    throw new InstagramPublishError("Meta did not grant publishing access. Check this account’s token and publishing permissions.", 403);
  }
  if (!response.ok || !data || data.error) {
    const detail = (
      data?.error?.error_user_msg ||
      data?.error?.message ||
      ""
    ).replace(/\s+/g, " ").trim().slice(0, 240);
    console.error("[nor-quran-ig]", path, data?.error ?? { status: response.status });
    // Meta code 1 on /media is almost always account/token setup, not the file itself.
    if (data?.error?.code === 1 && path.includes("/media")) {
      throw new InstagramPublishError(
        "Instagram could not create a media container (Meta error code 1). " +
          "Reconnect with a Facebook Page token that has pages_show_list, pages_read_engagement, " +
          "and instagram_content_publish, and ensure @nor.quran.313 is linked to that Page.",
        409,
      );
    }
    throw new InstagramPublishError(
      detail
        ? `Instagram rejected the request: ${detail}`
        : "Instagram rejected the request. Check the account, media, or selected track and try again.",
    );
  }
  return data;
}

function previewUrl(value: unknown, base?: URL) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" && !url.port && !url.username && !url.password &&
      !url.searchParams.has("access_token") &&
      (url.hostname.endsWith(".fbcdn.net") || url.hostname.endsWith(".cdninstagram.com") ||
        url.hostname === "lookaside.fbsbx.com") ? url : null;
  } catch {
    return null;
  }
}

async function musicCredential() {
  const auth = await credential();
  if (auth.host !== "graph.facebook.com") {
    throw new InstagramPublishError("Meta’s audio catalog requires a Facebook Business connection.", 409);
  }
  return auth;
}

export async function searchInstagramMusic(query: string, type: "music" | "original_sound", cursor?: string) {
  const auth = await musicCredential();
  const params = new URLSearchParams({ audio_type: type, user_id: auth.accountId, limit: "25" });
  if (query) params.set("search_query", query);
  if (cursor) params.set("after", cursor);
  const results = await graph<{ audio?: {
    audio_id?: unknown; title?: unknown; display_artist?: unknown; ig_username?: unknown; download_url?: unknown;
  }[]; paging?: { cursors?: { after?: unknown } } }>(auth, `ig_audio?${params}`);
  const seen = new Set<string>();
  const tracks = (Array.isArray(results.audio) ? results.audio : []).flatMap((track) => {
    if (typeof track?.audio_id !== "string" || !/^\d{1,30}$/.test(track.audio_id) || seen.has(track.audio_id)) return [];
    seen.add(track.audio_id);
    const artist = type === "original_sound" ? track.ig_username : track.display_artist;
    return [{
      id: track.audio_id,
      title: typeof track.title === "string" && track.title.trim() ? track.title : type === "original_sound" ? "Original audio" : "Untitled track",
      artist: typeof artist === "string" && artist ? (type === "original_sound" ? `@${artist}` : artist) : "",
      hasPreview: Boolean(previewUrl(track.download_url)),
    }];
  });
  const after = results.paging?.cursors?.after;
  const nextCursor = tracks.length && typeof after === "string" && after !== cursor && INSTAGRAM_MUSIC_CURSOR.test(after)
    ? after : null;
  return { tracks, nextCursor };
}

export async function getInstagramMusicPreview(id: string) {
  const auth = await musicCredential();
  const track = await graph<{ download_url?: unknown }>(auth, `${id}?${new URLSearchParams({ user_id: auth.accountId })}`);
  const source = previewUrl(track.download_url);
  if (!source) throw new InstagramPublishError("Meta doesn’t provide a preview for this track.", 404);

  // Meta’s CDN can reject playback from another site. Request a fresh URL and relay only audio/media from its CDN.
  const signal = AbortSignal.timeout(12_000);
  let url = source;
  try {
    for (let redirects = 0; redirects <= 2; redirects++) {
      const response = await fetch(url, { signal, redirect: "manual" });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const next = previewUrl(response.headers.get("location"), url);
        if (!next) break;
        url = next;
        continue;
      }

      const type = PREVIEW_TYPES.get(response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "");
      if (!response.ok || !response.body || !type || Number(response.headers.get("content-length")) > MAX_PREVIEW_BYTES) {
        await response.body?.cancel();
        break;
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) {
            if (size) return { type, bytes: Buffer.concat(chunks, size) };
            break;
          }
          size += value.byteLength;
          if (size > MAX_PREVIEW_BYTES) {
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      break;
    }
  } catch {
    // Both an expired or blocked preview URL and a CDN outage can be retried with a fresh lookup.
  }
  throw new InstagramPublishError("Could not play this preview from Meta. Try again or preview a different track.");
}

export async function prepareInstagramMedia(input: {
  image: Buffer; format: "square" | "post" | "story" | "reel"; caption: string; altText: string; audioId?: string;
}) {
  const auth = await credential();
  const reel = input.format === "reel";
  if (input.audioId && (!reel || auth.host !== "graph.facebook.com")) {
    throw new InstagramPublishError("Catalog music can only be used on Reels with a Facebook Business connection.", 409);
  }
  const bucket = await stagingBucket(reel);
  const object = `${randomUUID()}.${reel ? "mp4" : "jpg"}`;
  let media = input.image;
  if (reel) {
    try { media = await renderNorQuranReel(input.image); }
    catch { throw new InstagramPublishError("Could not render the Reel video. Check that FFmpeg is installed on the backend.", 503); }
    if (media.length > MAX_REEL_BYTES) throw new InstagramPublishError("The rendered Reel exceeds the Studio upload limit.", 413);
  }
  const uploaded = await bucket.upload(object, media, { contentType: reel ? "video/mp4" : "image/jpeg", upsert: false });
  if (uploaded.error) throw new InstagramPublishError("Could not stage the media in Supabase Storage.", 503);
  try {
    const signed = await bucket.createSignedUrl(object, LINK_SECONDS);
    if (signed.error || !signed.data?.signedUrl) {
      throw new InstagramPublishError("Could not create the temporary media URL for Instagram.", 503);
    }
    const fields: Record<string, string | boolean> = reel
      ? { video_url: signed.data.signedUrl, media_type: "REELS", share_to_feed: true }
      : { image_url: signed.data.signedUrl };
    if (reel && input.audioId) {
      fields.audio_configuration = JSON.stringify({ audio_id: input.audioId, audio_volume: 100 });
    }
    if (input.format === "story") fields.media_type = "STORIES";
    else {
      if (input.caption) fields.caption = input.caption;
      if (!reel && input.altText) fields.alt_text = input.altText;
    }
    const created = await graph<{ id?: string }>(auth, `${auth.accountId}/media`, fields);
    if (!created.id || !/^\d+$/.test(created.id)) throw new InstagramPublishError("Instagram did not return a publishable upload.");
    return encodeTicket({
      host: auth.host, accountId: auth.accountId, containerId: created.id,
      object, expires: Date.now() + LINK_SECONDS * 1000,
      hasMusic: Boolean(input.audioId),
    });
  } catch (error) {
    // A container alone cannot create a post. The caller didn't receive a publish ticket.
    await bucket.remove([object]).catch(() => undefined);
    throw error;
  }
}

export async function publishPreparedInstagramMedia(ticket: string) {
  const state = decodeTicket(ticket);
  const reel = state.object.endsWith(".mp4");
  const auth = await credential();
  if (auth.host !== state.host || auth.accountId !== state.accountId) {
    throw new InstagramPublishError("The Instagram account changed. Check Instagram before starting a new publish session.", 409, true);
  }
  const cleanup = async () => {
    try { await storage().from(reel ? REEL_BUCKET : BUCKET).remove([state.object]); } catch { /* Link expires on its own. */ }
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    const container = await graph<{ status_code?: string }>(
      auth, `${state.containerId}?fields=status_code`,
    );
    if (container.status_code === "PUBLISHED") {
      await cleanup();
      return { alreadyPublished: true };
    }
    if (container.status_code === "ERROR" || container.status_code === "EXPIRED") {
      await cleanup();
      throw new InstagramPublishError("Instagram could not process this upload. You can start a new publish attempt.", 422, true);
    }
    if (container.status_code === "FINISHED") {
      const result = await graph<{ id?: string; config_issue?: string }>(auth, `${auth.accountId}/media_publish`, { creation_id: state.containerId });
      if (!result.id || !/^\d+$/.test(result.id)) throw new InstagramPublishError("Meta did not confirm the post. Retry this same publish session to check it.");
      await cleanup();
      let warning = result.config_issue === "CAPTION_NOT_ATTACHED" ? "Meta published the post without its caption." : "";
      if (state.hasMusic) {
        const published = await graph<{ media_audio_type?: string }>(
          auth, `${result.id}?fields=media_audio_type`,
        ).catch(() => null);
        if (published?.media_audio_type !== "MUSIC") {
          warning = [warning, "The Reel was published, but Meta has not confirmed the music. Check the Reel before trying again."].filter(Boolean).join(" ");
        }
      }
      return { mediaId: result.id, alreadyPublished: false, ...(warning ? { warning } : {}) };
    }
    if (reel) return { processing: true, retryAfterSeconds: 60 } as const;
    if (attempt < 3) await delay(1000);
  }
  throw new InstagramPublishError("Instagram is still processing the image. Retry this same publish session.", 409);
}
