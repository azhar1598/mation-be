import { Router } from "express";
import { z } from "zod";

import { env } from "../config/env.js";
import { suggestNorHedayahAyah } from "../lib/norHedayahAyahAi.js";
import { generateNorHedayahPostCopy } from "../lib/norHedayahPostCopyAi.js";
import { checkNorQuranInstagramToken } from "../lib/norQuranInstagramToken.js";
import {
  deleteNorQuranMetaConnection,
  getNorQuranMetaConnection,
  issueNorQuranOAuthTicket,
  NOR_QURAN_META_PATH,
  norQuranMetaRedirect,
} from "../lib/norQuranMetaConnection.js";
import {
  getNorQuranAutomationStatus,
  runNorQuranAutoPublish,
  tickNorQuranAutomation,
  updateNorQuranAutomationConfig,
} from "../lib/norQuranAutoPublisher.js";
import {
  createNorHedayahPost,
  deleteNorHedayahPost,
  listNorHedayahPosts,
  listNorHedayahUsedReferenceKeys,
  norHedayahReferenceKey,
} from "../lib/norHedayahDb.js";

const router = Router();

const createPostSchema = z.object({
  surahNumber: z.number().int().min(1).max(114),
  ayahNumber: z.number().int().min(1),
  referenceLabel: z.string().min(2).max(120),
  arabicText: z.string().min(2).max(4000),
  translationText: z.string().min(2).max(4000),
  reflectionLine: z.string().max(500).optional(),
  postedAt: z.string().datetime().optional(),
  platforms: z.array(z.string().min(1).max(32)).optional(),
  status: z.enum(["draft", "posted", "scheduled"]).optional(),
  notes: z.string().max(500).optional(),
});

const suggestSchema = z.object({
  topicHint: z.string().max(200).optional(),
});

const copySourceSchema = z.object({
  arabicText: z.string().trim().max(4000),
  translationText: z.string().trim().max(4000),
  reference: z.string().trim().max(120),
}).refine((source) => Boolean(source.arabicText || source.translationText));

router.get("/meta/connection", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  if (env.norQuranInstagramAccessToken) {
    const result = await checkNorQuranInstagramToken();
    switch (result.kind) {
      case "connected":
        return res.json({
          configured: true,
          instagramUsername: env.norQuranInstagramUsername,
          connection: { igUsername: result.username, pageName: null, method: "access-token", source: result.source },
        });
      case "invalid":
        return res.status(422).json({
          message: "Meta rejected the token or its permissions. Use an Instagram Login token with instagram_business_basic or a Facebook Business token assigned to this Instagram account.",
        });
      case "wrong-account":
        return res.status(422).json({ message: `This token does not grant access to @${env.norQuranInstagramUsername}.` });
      case "dns-failure":
        return res.status(502).json({
          message: `The backend cannot resolve ${result.host}. Check its VPN or DNS filtering, then retry. Meta has not checked the token.`,
        });
      case "timeout":
        return res.status(504).json({ message: "Instagram did not respond in time. Retry after checking the backend’s network." });
      case "unavailable":
        return res.status(502).json({ message: "Could not verify the token with Instagram. Try again." });
    }
  }

  try {
    const connection = await getNorQuranMetaConnection();
    return res.json({
      configured: Boolean(norQuranMetaRedirect()),
      instagramUsername: env.norQuranInstagramUsername,
      connection: connection ? { ...connection, method: "oauth" } : null,
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error &&
      (error.code === "PGRST205" || error.code === "42P01")) {
      return res.status(503).json({
        message: "The Nor.Quran.313 Supabase connection table is missing. Run backend/sql/nor_quran_meta_connection.sql for Facebook OAuth, or set NOR_QURAN_INSTAGRAM_ACCESS_TOKEN on the backend.",
      });
    }
    return res.status(503).json({ message: "Nor.Quran.313 connection storage is unavailable. Check the backend's Supabase settings." });
  }
});

router.post("/meta/connect-url", (_req, res) => {
  res.set("Cache-Control", "no-store");
  if (env.norQuranInstagramAccessToken) {
    return res.status(409).json({ message: "Remove NOR_QURAN_INSTAGRAM_ACCESS_TOKEN to use Facebook OAuth." });
  }
  const redirect = norQuranMetaRedirect();
  if (!redirect) {
    return res.status(503).json({ message: "Configure Nor.Quran.313 Meta OAuth on the backend first." });
  }
  const start = new URL(`${NOR_QURAN_META_PATH}/start`, redirect);
  start.searchParams.set("ticket", issueNorQuranOAuthTicket("launch"));
  return res.json({ url: start.href });
});

router.delete("/meta/connection", async (_req, res) => {
  if (env.norQuranInstagramAccessToken) {
    return res.status(409).json({ message: "Remove NOR_QURAN_INSTAGRAM_ACCESS_TOKEN from the backend to disconnect." });
  }
  try {
    await deleteNorQuranMetaConnection();
    return res.json({ ok: true });
  } catch {
    return res.status(503).json({ message: "Could not disconnect Nor.Quran.313." });
  }
});

router.get("/posts", async (req, res) => {
  const limit = Number(req.query.limit) || 120;
  const posts = await listNorHedayahPosts(limit);
  const keys = await listNorHedayahUsedReferenceKeys();
  return res.json({ posts, usedCount: keys.length });
});

router.post("/posts", async (req, res) => {
  const parsed = createPostSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid post payload." });
  }
  const result = await createNorHedayahPost(parsed.data);
  if (!result.post) {
    return res.status(409).json({ message: result.error ?? "Could not save." });
  }
  return res.status(201).json({ post: result.post });
});

router.delete("/posts/:id", async (req, res) => {
  const ok = await deleteNorHedayahPost(req.params.id);
  if (!ok) {
    return res.status(500).json({ message: "Could not delete post." });
  }
  return res.json({ ok: true });
});

router.post("/generate-copy", async (req, res) => {
  const parsed = copySourceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Add verse text before generating copy." });
  }
  if (!env.geminiApiKey.trim()) {
    return res.status(503).json({ message: "AI copy generation is not configured." });
  }
  try {
    const copy = await generateNorHedayahPostCopy(parsed.data);
    return res.json({ copy });
  } catch {
    return res.status(502).json({ message: "Could not generate AI post copy." });
  }
});

router.post("/suggest-ayah", async (req, res) => {
  if (!env.geminiApiKey) {
    return res.status(503).json({
      message: "Set GEMINI_API_KEY on the backend for AI ayah suggestions.",
    });
  }
  const parsed = suggestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid suggest payload." });
  }
  const usedReferenceKeys = await listNorHedayahUsedReferenceKeys();
  const result = await suggestNorHedayahAyah({
    usedReferenceKeys,
    topicHint: parsed.data.topicHint,
  });
  if (!result.ayah) {
    return res.status(502).json({ message: result.message ?? "Suggest failed." });
  }
  const key = norHedayahReferenceKey(
    result.ayah.surahNumber,
    result.ayah.ayahNumber,
  );
  return res.json({
    ayah: result.ayah,
    referenceKey: key,
    usedCount: usedReferenceKeys.length,
  });
});

const automationUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  times: z.array(z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/)).min(1).max(12).optional(),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
});

router.get("/automation", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  return res.json(await getNorQuranAutomationStatus());
});

router.put("/automation", async (req, res) => {
  const parsed = automationUpdateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid automation schedule." });
  }
  try {
    return res.json(await updateNorQuranAutomationConfig(parsed.data));
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not update automation.";
    return res.status(503).json({ message });
  }
});

router.post("/automation/run", async (_req, res) => {
  try {
    const record = await runNorQuranAutoPublish("manual");
    const statusCode = record.status === "published" ? 200 : 502;
    return res.status(statusCode).json({
      record,
      status: await getNorQuranAutomationStatus(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not run automation.";
    return res.status(409).json({ message });
  }
});

/** Called by Vercel Cron every minute — no browser session required. */
router.post("/automation/tick", async (req, res) => {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const auth = String(req.headers.authorization || "");
  const isVercelCron = Boolean(req.headers["x-vercel-cron"]);
  if (cronSecret && auth !== `Bearer ${cronSecret}` && !isVercelCron) {
    return res.status(401).json({ message: "Unauthorized cron request." });
  }
  try {
    const result = await tickNorQuranAutomation();
    return res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Tick failed.";
    return res.status(500).json({ message });
  }
});

export default router;