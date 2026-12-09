import { Router } from "express";

import { env } from "../config/env.js";
import { isQuotaError } from "../lib/geminiAnalysis.js";
import {
  getEpisodeBySlug,
  listTrendingEpisodes,
  mergeEpisodeAnalysis,
} from "../lib/db.js";
import {
  attachTranscriptMoments,
  transcriptMomentsUserMessage,
} from "../lib/transcriptMoments.js";
import { fetchYouTubeLinkDetails } from "../lib/youtube.js";

const router = Router();

router.get("/trending", async (req, res) => {
  const limit = Math.min(Number(req.query.limit || 6), 20);
  const trending = await listTrendingEpisodes(limit);
  return res.json({ episodes: trending });
});

router.get("/:slug", async (req, res) => {
  const episode = await getEpisodeBySlug(req.params.slug);
  if (!episode) {
    return res.status(404).json({ message: "Episode not found." });
  }
  return res.json({ episode });
});

router.post("/:slug/transcript-moments", async (req, res) => {
  const episode = await getEpisodeBySlug(req.params.slug);
  if (!episode) {
    return res.status(404).json({ message: "Episode not found." });
  }

  const byokKey = String(req.headers["x-gemini-api-key"] || "").trim();
  const serverKey = env.geminiApiKey.trim();
  const apiKey = byokKey || serverKey;
  if (!apiKey) {
    return res.status(402).json({
      code: "KEY_REQUIRED",
      message: "Add a Gemini API key to extract transcript moments.",
    });
  }

  try {
    const details = await fetchYouTubeLinkDetails(episode.videoId);
    const withMoments = await attachTranscriptMoments(
      apiKey,
      episode.analysis,
      details,
    );
    const saved = await mergeEpisodeAnalysis(episode.videoId, {
      transcriptMoments: withMoments.transcriptMoments,
      hasCaptions: details.hasCaptions,
      captionLanguages:
        details.captionLanguages.length > 0
          ? details.captionLanguages
          : undefined,
    });
    const message = transcriptMomentsUserMessage(withMoments.transcriptMoments);
    if (!saved) {
      return res.json({
        episode: { ...episode, analysis: withMoments },
        persisted: false,
        message,
      });
    }
    return res.json({ episode: saved, persisted: true, message });
  } catch (error) {
    if (isQuotaError(error)) {
      return res.status(429).json({
        code: "GEMINI_QUOTA",
        message: "Gemini quota exceeded. Try again later.",
      });
    }
    const message =
      error instanceof Error ? error.message : "Extraction failed.";
    return res.status(502).json({ message });
  }
});

export default router;
