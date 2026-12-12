import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";

import { env } from "./config/env.js";
import adminRouter from "./routes/admin.js";
import episodesRouter from "./routes/episodes.js";
import oauthRouter from "./routes/oauth.js";
import norQuranInstagramPublish from "./routes/norQuranInstagramPublish.js";
import {
  startNorQuranAutoScheduler,
  tickNorQuranAutomation,
} from "./lib/norQuranAutoPublisher.js";
import { startSocialScheduler } from "./lib/socialScheduler.js";

const app = express();
console.log(env.corsOrigins);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || env.corsOrigins.includes(origin.replace(/\/$/, ""))) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  }),
);
// Image/Reel uploads have their own bounded parser and admin guard.
app.use("/api/admin/nor-hedayah/instagram", norQuranInstagramPublish);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/health", (_req, res) => {
  // Keep this sync and cheap — Vercel will time out if we scan ffmpeg/yt-dlp/beds here.
  res.json({
    ok: true,
    service: "admin-hub-backend",
    gemini: Boolean(env.geminiApiKey),
    supabase: Boolean(env.supabaseUrl && env.supabaseServiceRoleKey),
  });
});

/** Vercel Cron — must stay outside requireAdmin. */
app.post("/api/cron/nor-quran-automation", async (req, res) => {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const auth = String(req.headers.authorization || "");
  const isVercelCron = Boolean(req.headers["x-vercel-cron"]);
  if (cronSecret && auth !== `Bearer ${cronSecret}` && !isVercelCron) {
    return res.status(401).json({ message: "Unauthorized cron request." });
  }
  try {
    return res.json(await tickNorQuranAutomation());
  } catch (err) {
    const message = err instanceof Error ? err.message : "Tick failed.";
    return res.status(500).json({ message });
  }
});

app.use("/api/episodes", episodesRouter);
app.use("/api/admin", adminRouter);
app.use("/api/oauth", oauthRouter);

app.listen(env.port, () => {
  startSocialScheduler();
  startNorQuranAutoScheduler();
  console.log(`Admin Hub backend listening on http://localhost:${env.port}`);
});
