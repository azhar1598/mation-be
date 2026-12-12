import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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

type AutomationRow = {
  enabled: boolean;
  times: string[] | null;
  days: number[] | null;
  audio_id: string | null;
  audio_label: string | null;
  completed_slots: string[] | null;
  history: unknown;
};

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

function database(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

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

function normalizeState(raw: Partial<{
  config: Partial<NorQuranAutomationConfig>;
  completedSlots: string[];
  history: NorQuranAutoRunRecord[];
}> | null | undefined): PersistedState {
  const base = defaultState();
  const times = Array.isArray(raw?.config?.times)
    ? raw.config.times.filter((t): t is string => typeof t === "string" && TIME_RE.test(t))
    : base.config.times;
  const days = Array.isArray(raw?.config?.days)
    ? Array.from(
        new Set(
          raw.config.days.filter(
            (d): d is number => Number.isInteger(d) && d >= 0 && d <= 6,
          ),
        ),
      ).sort()
    : base.config.days;
  return {
    config: {
      enabled:
        typeof raw?.config?.enabled === "boolean"
          ? raw.config.enabled
          : base.config.enabled,
      times: times.length > 0 ? Array.from(new Set(times)).sort() : base.config.times,
      days: days.length > 0 ? days : base.config.days,
      format: "reel",
      audioId: raw?.config?.audioId || base.config.audioId,
      audioLabel: raw?.config?.audioLabel || base.config.audioLabel,
    },
    completedSlots: Array.isArray(raw?.completedSlots)
      ? raw.completedSlots.slice(-60)
      : [],
    history: Array.isArray(raw?.history) ? raw.history.slice(0, MAX_HISTORY) : [],
  };
}

function rowToState(row: AutomationRow): PersistedState {
  return normalizeState({
    config: {
      enabled: row.enabled,
      times: row.times ?? undefined,
      days: row.days ?? undefined,
      audioId: row.audio_id ?? undefined,
      audioLabel: row.audio_label ?? undefined,
    },
    completedSlots: row.completed_slots ?? [],
    history: Array.isArray(row.history)
      ? (row.history as NorQuranAutoRunRecord[])
      : [],
  });
}

async function loadState(): Promise<PersistedState> {
  const db = database();
  if (!db) return defaultState();
  try {
    const { data, error } = await db
      .from("nor_quran_automation")
      .select(
        "enabled, times, days, audio_id, audio_label, completed_slots, history",
      )
      .eq("id", "default")
      .maybeSingle();
    if (error || !data) return defaultState();
    return rowToState(data as AutomationRow);
  } catch {
    return defaultState();
  }
}

async function saveState(state: PersistedState): Promise<void> {
  const db = database();
  if (!db) {
    throw new Error(
      "Automation storage is not configured (Supabase). Pause/Resume cannot persist.",
    );
  }
  const { error } = await db.from("nor_quran_automation").upsert({
    id: "default",
    enabled: state.config.enabled,
    times: state.config.times,
    days: state.config.days,
    audio_id: state.config.audioId,
    audio_label: state.config.audioLabel,
    completed_slots: state.completedSlots.slice(-60),
    history: state.history.slice(0, MAX_HISTORY),
    updated_at: new Date().toISOString(),
  });
  if (error) {
    throw new Error(
      `Could not save automation settings: ${error.message}. Run sql/nor_quran_automation.sql in Supabase.`,
    );
  }
}

/** All schedule times / days are interpreted in India Standard Time. */
const SCHEDULE_TZ = "Asia/Kolkata";

function statusFromState(state: PersistedState) {
  return {
    config: state.config,
    running,
    timezone: "IST (Asia/Kolkata)",
    nextRunAt: computeNextRunIso(state.config),
    history: state.history,
  };
}

function partsInIst(d: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
} {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: SCHEDULE_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  });
  const map = Object.fromEntries(
    fmt.formatToParts(d).map((p) => [p.type, p.value]),
  );
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    weekday: weekdayMap[map.weekday] ?? 0,
  };
}

function localDateKey(d: Date): string {
  const p = partsInIst(d);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

function localTimeKey(d: Date): string {
  const p = partsInIst(d);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** Convert an IST calendar date + HH:mm into a UTC ISO instant. */
function istWallTimeToUtcIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): string {
  // IST is always UTC+05:30 (no DST).
  const utcMs = Date.UTC(year, month - 1, day, hour, minute) - (5 * 60 + 30) * 60_000;
  return new Date(utcMs).toISOString();
}

function addCalendarDaysIst(
  year: number,
  month: number,
  day: number,
  offset: number,
): { year: number; month: number; day: number; weekday: number } {
  // Civil-date arithmetic (IST has no DST; weekday of a calendar date is universal).
  const base = new Date(Date.UTC(year, month - 1, day + offset));
  return {
    year: base.getUTCFullYear(),
    month: base.getUTCMonth() + 1,
    day: base.getUTCDate(),
    weekday: base.getUTCDay(),
  };
}

function computeNextRunIso(
  config: NorQuranAutomationConfig,
  now = new Date(),
): string | null {
  if (!config.enabled || config.times.length === 0 || config.days.length === 0) {
    return null;
  }
  const sorted = [...config.times].sort();
  const nowParts = partsInIst(now);
  const nowHm = localTimeKey(now);
  for (let offset = 0; offset <= 7; offset++) {
    const day = addCalendarDaysIst(
      nowParts.year,
      nowParts.month,
      nowParts.day,
      offset,
    );
    if (!config.days.includes(day.weekday)) continue;
    for (const t of sorted) {
      if (offset === 0 && t <= nowHm) continue;
      const [h, m] = t.split(":").map(Number);
      return istWallTimeToUtcIso(day.year, day.month, day.day, h, m);
    }
  }
  return null;
}

let running = false;
let schedulerStarted = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function getNorQuranAutomationStatus() {
  return statusFromState(await loadState());
}

export async function updateNorQuranAutomationConfig(patch: {
  enabled?: boolean;
  times?: string[];
  days?: number[];
}) {
  const state = await loadState();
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
  await saveState(state);
  // Return the in-memory state we just saved — never reload before the write is confirmed.
  return statusFromState(state);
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
  const state = await loadState();
  let reference = "";

  try {
    const usedReferenceKeys = await listNorHedayahUsedReferenceKeys();
    const suggested = await suggestNorHedayahAyah({ usedReferenceKeys });
    if (!suggested.ayah) {
      throw new Error(suggested.message ?? "Could not suggest a unique ayah.");
    }
    const ayah = suggested.ayah;
    reference = ayah.reference;

    const copy = await generateNorHedayahPostCopy({
      arabicText: ayah.arabicText,
      translationText: ayah.translationText,
      reference: ayah.reference,
    });
    const hashtags = copy.hashtags
      .map((h) => (h.startsWith("#") ? h : `#${h}`))
      .join(" ");
    const fullCaption = [copy.caption, hashtags].filter(Boolean).join("\n\n").trim();

    const jpeg = await renderNorQuranCardJpeg({
      arabicText: ayah.arabicText,
      translationText: ayah.translationText,
      reference: ayah.reference,
    });

    const ticket = await prepareInstagramMedia({
      image: jpeg,
      format: "reel",
      caption: fullCaption,
      altText: `${ayah.reference} — ${ayah.translationText}`,
      audioId: state.config.audioId,
    });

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
    const latest = await loadState();
    if (slotKey && !latest.completedSlots.includes(slotKey)) {
      latest.completedSlots = [...latest.completedSlots, slotKey].slice(-60);
    }
    latest.history = [record, ...latest.history].slice(0, MAX_HISTORY);
    await saveState(latest);
    console.log(`[nor-quran-auto] ${record.message}`);
    return record;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Automated publish failed.";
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
    try {
      const latest = await loadState();
      latest.history = [record, ...latest.history].slice(0, MAX_HISTORY);
      await saveState(latest);
    } catch {
      // History persistence is best-effort on failure paths.
    }
    console.error(
      `[nor-quran-auto] Failed (${reference || "no ayah"}):`,
      message,
    );
    return record;
  } finally {
    running = false;
  }
}

/** Cron-safe tick — call from Vercel Cron or local setInterval. */
export async function tickNorQuranAutomation(): Promise<{
  ran: boolean;
  slotKey?: string;
  record?: NorQuranAutoRunRecord;
}> {
  if (running) return { ran: false };
  const state = await loadState();
  if (!state.config.enabled) return { ran: false };

  const now = new Date();
  if (!state.config.days.includes(partsInIst(now).weekday)) return { ran: false };
  const today = localDateKey(now);
  const currentHm = localTimeKey(now);
  const slotKey = `${today} ${currentHm}`;

  if (
    !state.config.times.includes(currentHm) ||
    state.completedSlots.includes(slotKey)
  ) {
    return { ran: false };
  }

  state.completedSlots = [...state.completedSlots, slotKey].slice(-60);
  await saveState(state);
  const record = await runNorQuranAutoPublish("scheduled", slotKey);
  return { ran: true, slotKey, record };
}

export function startNorQuranAutoScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  console.log(
    "[nor-quran-auto] Interval scheduler started (times in IST / Asia/Kolkata).",
  );
  setInterval(() => {
    void tickNorQuranAutomation();
  }, 30_000);
}
