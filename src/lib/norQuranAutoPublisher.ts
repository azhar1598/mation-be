import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { suggestNorHedayahAyah } from "./norHedayahAyahAi.js";
import {
  createNorHedayahPost,
  listNorHedayahUsedReferenceKeys,
} from "./norHedayahDb.js";
import { generateNorHedayahPostCopy } from "./norHedayahPostCopyAi.js";
import { renderNorQuranCardJpeg } from "./norQuranCardRenderer.js";
import {
  prepareInstagramMedia,
  publishPreparedInstagramMedia,
} from "./norQuranInstagramPublish.js";

const DEFAULT_REEL_AUDIO_ID = "632269391951772";
const DEFAULT_REEL_TRACK_LABEL = "The Pearly Gates · Brent Bourgeois";
const DEFAULT_TIMES = ["07:00", "12:00", "17:00", "21:00"];
const STATE_FILE = path.resolve(process.cwd(), ".nor-quran-automation.json");
const MAX_HISTORY = 25;

export type NorQuranAutoRunRecord = {
  id: string;
  startedAt: string;
  finishedAt: string;
  trigger: "scheduled" | "manual";
  slotKey?: string;
  status: "published" | "failed";
  reference?: string;
  mediaId?: string;
  message: string;
};

export type NorQuranAutomationConfig = {
  enabled: boolean;
  times: string[];
  days: number[];
  format: "reel";
  audioId: string;
  audioLabel: string;
};

type PersistedState = {
  config: NorQuranAutomationConfig;
  completedSlots: string[];
  history: NorQuranAutoRunRecord[];
};

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

function defaultState(): PersistedState {
  return {
    config: {
      enabled: true,
      times: [...DEFAULT_TIMES],
      days: [...ALL_DAYS],
      format: "reel",
      audioId: DEFAULT_REEL_AUDIO_ID,
      audioLabel: DEFAULT_REEL_TRACK_LABEL,
    },
    completedSlots: [],
    history: [],
  };
}

function loadState(): PersistedState {
  if (!existsSync(STATE_FILE)) return defaultState();
  try {
    const raw = JSON.parse(readFileSync(STATE_FILE, "utf8")) as Partial<PersistedState>;
    const base = defaultState();
    const times = Array.isArray(raw.config?.times)
      ? raw.config.times.filter((t): t is string => typeof t === "string" && TIME_RE.test(t))
      : base.config.times;
    const days = Array.isArray(raw.config?.days)
      ? Array.from(new Set(raw.config.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))).sort()
      : base.config.days;
    return {
      config: {
        enabled: typeof raw.config?.enabled === "boolean" ? raw.config.enabled : base.config.enabled,
        times: times.length > 0 ? Array.from(new Set(times)).sort() : base.config.times,
        days: days.length > 0 ? days : base.config.days,
        format: "reel",
        audioId: raw.config?.audioId || base.config.audioId,
        audioLabel: raw.config?.audioLabel || base.config.audioLabel,
      },
      completedSlots: Array.isArray(raw.completedSlots)
        ? raw.completedSlots.slice(-60)
        : [],
      history: Array.isArray(raw.history) ? raw.history.slice(0, MAX_HISTORY) : [],
    };
  } catch {
    return defaultState();
  }
}

function saveState(state: PersistedState): void {
  try {
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch (err) {
    console.error("[nor-quran-auto] Could not persist state:", err);
  }
}

function localDateKey(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function localTimeKey(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function computeNextRunIso(config: NorQuranAutomationConfig, now = new Date()): string | null {
  if (!config.enabled || config.times.length === 0 || config.days.length === 0) return null;
  const sorted = [...config.times].sort();
  const nowHm = localTimeKey(now);
  for (let offset = 0; offset <= 7; offset++) {
    const candidate = new Date(now);
    candidate.setDate(candidate.getDate() + offset);
    if (!config.days.includes(candidate.getDay())) continue;
    for (const t of sorted) {
      if (offset === 0 && t <= nowHm) continue;
      const [h, m] = t.split(":").map(Number);
      candidate.setHours(h, m, 0, 0);
      return candidate.toISOString();
    }
  }
  return null;
}

let running = false;
let schedulerStarted = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getNorQuranAutomationStatus() {
  const state = loadState();
  return {
    config: state.config,
    running,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    nextRunAt: computeNextRunIso(state.config),
    history: state.history,
  };
}

export function updateNorQuranAutomationConfig(patch: {
  enabled?: boolean;
  times?: string[];
  days?: number[];
}) {
  const state = loadState();
  if (typeof patch.enabled === "boolean") {
    state.config.enabled = patch.enabled;
  }
  if (Array.isArray(patch.times)) {
    const valid = Array.from(
      new Set(patch.times.map((t) => t.trim()).filter((t) => TIME_RE.test(t))),
    ).sort();
    if (valid.length > 0) {
      state.config.times = valid.slice(0, 12);
    }
  }
  if (Array.isArray(patch.days)) {
    const validDays = Array.from(
      new Set(patch.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
    ).sort();
    if (validDays.length > 0) {
      state.config.days = validDays;
    }
  }
  saveState(state);
  return getNorQuranAutomationStatus();
}

export async function runNorQuranAutoPublish(
  trigger: "scheduled" | "manual",
  slotKey?: string,
): Promise<NorQuranAutoRunRecord> {
  if (running) {
    throw new Error("An automated publish is already in progress.");
  }
  running = true;
  const startedAt = new Date().toISOString();
  const state = loadState();
  let reference = "";

  try {
    // 1. Suggest a unique ayah not yet in nor_hedayah_posts
    const usedReferenceKeys = await listNorHedayahUsedReferenceKeys();
    const suggested = await suggestNorHedayahAyah({ usedReferenceKeys });
    if (!suggested.ayah) {
      throw new Error(suggested.message ?? "Could not suggest a unique ayah.");
    }
    const ayah = suggested.ayah;
    reference = ayah.reference;

    // 2. Generate caption, hashtags & alt text
    const copy = await generateNorHedayahPostCopy({
      arabicText: ayah.arabicText,
      translationText: ayah.translationText,
      reference: ayah.reference,
    });
    const hashtags = copy.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
    const fullCaption = [copy.caption, hashtags].filter(Boolean).join("\n\n").trim();

    // 3. Render 1080x1920 verse card JPEG via headless Chrome
    const jpeg = await renderNorQuranCardJpeg({
      arabicText: ayah.arabicText,
      translationText: ayah.translationText,
      reference: ayah.reference,
    });

    // 4. Stage Reel (FFmpeg + Supabase Storage + Instagram Graph API) with default music
    const ticket = await prepareInstagramMedia({
      image: jpeg,
      format: "reel",
      caption: fullCaption,
      altText: `${ayah.reference} — ${ayah.translationText}`,
      audioId: state.config.audioId,
    });

    // 5. Poll until Instagram finishes processing and publishes the Reel
    let mediaId: string | undefined;
    let warning = "";
    for (let attempt = 0; attempt < 16; attempt++) {
      const res = await publishPreparedInstagramMedia(ticket);
      if ("processing" in res && res.processing) {
        await sleep(15_000);
        continue;
      }
      mediaId = "mediaId" in res ? res.mediaId : undefined;
      warning = "warning" in res && res.warning ? res.warning : "";
      break;
    }
    if (!mediaId) {
      throw new Error("Instagram did not finish processing the Reel in time.");
    }

    // 6. Log to nor_hedayah_posts
    await createNorHedayahPost({
      surahNumber: ayah.surahNumber,
      ayahNumber: ayah.ayahNumber,
      referenceLabel: ayah.reference,
      arabicText: ayah.arabicText,
      translationText: ayah.translationText,
      platforms: ["instagram"],
      status: "posted",
      notes: `Auto-published Reel (${state.config.audioLabel})`,
    });

    const record: NorQuranAutoRunRecord = {
      id: `${Date.now()}`,
      startedAt,
      finishedAt: new Date().toISOString(),
      trigger,
      slotKey,
      status: "published",
      reference,
      mediaId,
      message: warning
        ? `Published ${reference} (${warning})`
        : `Published ${reference} as Reel with ${state.config.audioLabel}.`,
    };
    const latest = loadState();
    if (slotKey && !latest.completedSlots.includes(slotKey)) {
      latest.completedSlots = [...latest.completedSlots, slotKey].slice(-60);
    }
    latest.history = [record, ...latest.history].slice(0, MAX_HISTORY);
    saveState(latest);
    console.log(`[nor-quran-auto] ${record.message}`);
    return record;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Automated publish failed.";
    const record: NorQuranAutoRunRecord = {
      id: `${Date.now()}`,
      startedAt,
      finishedAt: new Date().toISOString(),
      trigger,
      slotKey,
      status: "failed",
      reference: reference || undefined,
      message,
    };
    const latest = loadState();
    latest.history = [record, ...latest.history].slice(0, MAX_HISTORY);
    saveState(latest);
    console.error(`[nor-quran-auto] Failed (${reference || "no ayah"}):`, message);
    return record;
  } finally {
    running = false;
  }
}

async function tick(): Promise<void> {
  if (running) return;
  const state = loadState();
  if (!state.config.enabled) return;

  const now = new Date();
  if (!state.config.days.includes(now.getDay())) return;
  const today = localDateKey(now);
  const currentHm = localTimeKey(now);
  const slotKey = `${today} ${currentHm}`;

  if (state.config.times.includes(currentHm) && !state.completedSlots.includes(slotKey)) {
    // Mark slot immediately so a second tick in the same minute never double-fires
    state.completedSlots = [...state.completedSlots, slotKey].slice(-60);
    saveState(state);
    await runNorQuranAutoPublish("scheduled", slotKey);
  }
}

export function startNorQuranAutoScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const state = loadState();
  console.log(
    `[nor-quran-auto] Scheduler active (enabled=${state.config.enabled}, times=${state.config.times.join(", ")})`,
  );
  setInterval(() => {
    void tick();
  }, 30_000);
}
