import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";

import { env } from "./config/env.js";
import adminRouter from "./routes/admin.js";
import episodesRouter from "./routes/episodes.js";
import oauthRouter from "./routes/oauth.js";
import norQuranInstagramPublish from "./routes/norQuranInstagramPublish.js";
import { clipExportStatus } from "./lib/momentClip.js";
import { startNorQuranAutoScheduler } from "./lib/norQuranAutoPublisher.js";
import { startSocialScheduler } from "./lib/socialScheduler.js";

const app = express();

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

app.get("/health", async (_req, res) => {
  res.json({
    ok: true,
    service: "admin-hub-backend",
    gemini: Boolean(env.geminiApiKey),
    supabase: Boolean(env.supabaseUrl && env.supabaseServiceRoleKey),
    momentClips: await clipExportStatus(),
  });
});

app.use("/api/episodes", episodesRouter);
app.use("/api/admin", adminRouter);
app.use("/api/oauth", oauthRouter);

app.listen(env.port, () => {
  startSocialScheduler();
  startNorQuranAutoScheduler();
  console.log(`Admin Hub backend listening on http://localhost:${env.port}`);
});
