import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type NorHedayahPostRow = {
  id: string;
  surah_number: number;
  ayah_number: number;
  reference_label: string;
  reference_key: string;
  arabic_text: string;
  translation_text: string;
  reflection_line: string;
  posted_at: string;
  platforms: string[];
  status: "draft" | "posted" | "scheduled";
  notes: string;
  created_at: string;
};

export type NorHedayahPost = {
  id: string;
  surahNumber: number;
  ayahNumber: number;
  referenceLabel: string;
  referenceKey: string;
  arabicText: string;
  translationText: string;
  reflectionLine: string;
  postedAt: string;
  platforms: string[];
  status: "draft" | "posted" | "scheduled";
  notes: string;
  createdAt: string;
};

function database(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function norHedayahReferenceKey(
  surahNumber: number,
  ayahNumber: number,
): string {
  return `${surahNumber}:${ayahNumber}`;
}

function rowToPost(row: NorHedayahPostRow): NorHedayahPost {
  return {
    id: row.id,
    surahNumber: row.surah_number,
    ayahNumber: row.ayah_number,
    referenceLabel: row.reference_label,
    referenceKey: row.reference_key,
    arabicText: row.arabic_text,
    translationText: row.translation_text,
    reflectionLine: row.reflection_line,
    postedAt: row.posted_at,
    platforms: row.platforms ?? [],
    status: row.status,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

export async function listNorHedayahPosts(
  limit = 120,
): Promise<NorHedayahPost[]> {
  const db = database();
  if (!db) return [];
  const { data, error } = await db
    .from("nor_hedayah_posts")
    .select("*")
    .order("posted_at", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return (data as NorHedayahPostRow[]).map(rowToPost);
}

export async function listNorHedayahUsedReferenceKeys(): Promise<string[]> {
  const db = database();
  if (!db) return [];
  const { data, error } = await db
    .from("nor_hedayah_posts")
    .select("reference_key");
  if (error || !data) return [];
  return (data as { reference_key: string }[]).map((r) => r.reference_key);
}

export async function norHedayahReferenceExists(
  referenceKey: string,
): Promise<boolean> {
  const db = database();
  if (!db) return false;
  const { data, error } = await db
    .from("nor_hedayah_posts")
    .select("id")
    .eq("reference_key", referenceKey)
    .maybeSingle();
  if (error) return false;
  return Boolean(data);
}

export type CreateNorHedayahPostInput = {
  surahNumber: number;
  ayahNumber: number;
  referenceLabel: string;
  arabicText: string;
  translationText: string;
  reflectionLine?: string;
  postedAt?: string;
  platforms?: string[];
  status?: "draft" | "posted" | "scheduled";
  notes?: string;
};

export async function createNorHedayahPost(
  input: CreateNorHedayahPostInput,
): Promise<{ post: NorHedayahPost | null; error?: string }> {
  const db = database();
  if (!db) {
    return { post: null, error: "Database not configured (Supabase env)." };
  }

  const referenceKey = norHedayahReferenceKey(
    input.surahNumber,
    input.ayahNumber,
  );

  if (await norHedayahReferenceExists(referenceKey)) {
    return {
      post: null,
      error: `This ayah is already in your ledger (${referenceKey}).`,
    };
  }

  const { data, error } = await db
    .from("nor_hedayah_posts")
    .insert({
      surah_number: input.surahNumber,
      ayah_number: input.ayahNumber,
      reference_label: input.referenceLabel.trim(),
      reference_key: referenceKey,
      arabic_text: input.arabicText.trim(),
      translation_text: input.translationText.trim(),
      reflection_line: (input.reflectionLine ?? "").trim(),
      posted_at: input.postedAt ?? new Date().toISOString(),
      platforms: input.platforms ?? ["instagram", "threads"],
      status: input.status ?? "posted",
      notes: (input.notes ?? "").trim(),
    })
    .select("*")
    .single();

  if (error || !data) {
    return {
      post: null,
      error: error?.message ?? "Could not save post.",
    };
  }

  return { post: rowToPost(data as NorHedayahPostRow) };
}

export async function deleteNorHedayahPost(id: string): Promise<boolean> {
  const db = database();
  if (!db) return false;
  const { error } = await db.from("nor_hedayah_posts").delete().eq("id", id);
  return !error;
}