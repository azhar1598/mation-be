import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

import { env } from "../config/env.js";
import {
  norHedayahReferenceKey,
  type CreateNorHedayahPostInput,
} from "./norHedayahDb.js";

const ayahSchema = z.object({
  surahNumber: z.number().int().min(1).max(114),
  ayahNumber: z.number().int().min(1),
  surahName: z.string().min(2).max(80),
  reference: z.string().min(3).max(120),
  arabicText: z.string().min(2).max(2000),
  translationText: z.string().min(2).max(2000),
});

export type SuggestedAyah = z.infer<typeof ayahSchema>;

function parseJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  const body = fenced?.[1]?.trim() ?? trimmed;
  return JSON.parse(body) as unknown;
}

export function suggestedAyahToDraft(
  s: SuggestedAyah,
): CreateNorHedayahPostInput & { referenceKey: string } {
  return {
    surahNumber: s.surahNumber,
    ayahNumber: s.ayahNumber,
    referenceLabel: s.reference,
    arabicText: s.arabicText,
    translationText: s.translationText,
    reflectionLine: "",
    referenceKey: norHedayahReferenceKey(s.surahNumber, s.ayahNumber),
  };
}

export async function suggestNorHedayahAyah(options: {
  usedReferenceKeys: string[];
  apiKey?: string;
  topicHint?: string;
}): Promise<{ ayah: SuggestedAyah | null; message?: string }> {
  const apiKey = (options.apiKey || env.geminiApiKey).trim();
  if (!apiKey) {
    return {
      ayah: null,
      message: "Set GEMINI_API_KEY on the backend to suggest ayahs.",
    };
  }

  const used = options.usedReferenceKeys.slice(0, 500);
  const usedBlock =
    used.length > 0
      ? used.join(", ")
      : "(none yet — pick any meaningful ayah)";

  const topic = options.topicHint?.trim()
    ? `Theme hint for today: ${options.topicHint.trim()}`
    : "Pick an ayah suitable for daily encouragement on Instagram/Threads.";

  const model = env.geminiModel || "gemini-3.8-flash";
  const prompt = `You help run "Nor.Quran.313", a Quran-focused Instagram and Threads page.

${topic}

ALREADY POSTED (surah:ayah keys — you MUST NOT repeat any of these):
${usedBlock}

Choose ONE different ayah from the Quran. Use accurate Uthmani Arabic script for arabicText and a clear, modest English translation (Sahih International style is fine; do not invent text).

Return ONLY valid JSON (no markdown):
{
  "surahNumber": number,
  "ayahNumber": number,
  "surahName": string,
  "reference": string,
  "arabicText": string,
  "translationText": string
}

Rules:
- reference format example: "Ar-Rahman 55:13"
- Must not match any key in ALREADY POSTED when formatted as surahNumber:ayahNumber`;

  const ai = new GoogleGenAI({ apiKey });
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const response = await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { temperature: attempt === 0 ? 0.55 : 0.85 },
    });

    const text = response.text?.trim();
    if (!text) continue;

    try {
      const parsed = ayahSchema.parse(parseJson(text));
      const key = norHedayahReferenceKey(parsed.surahNumber, parsed.ayahNumber);
      if (used.includes(key)) continue;
      const reference =
        parsed.reference.trim() ||
        `${parsed.surahName} ${parsed.surahNumber}:${parsed.ayahNumber}`;
      return { ayah: { ...parsed, reference } };
    } catch {
      continue;
    }
  }

  return {
    ayah: null,
    message:
      "Could not generate a unique ayah. Try again or add fewer duplicates in the ledger.",
  };
}