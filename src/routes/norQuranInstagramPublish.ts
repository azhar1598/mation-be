import { Router, json, type ErrorRequestHandler, type Response } from "express";
import { z } from "zod";

import { requireAdmin } from "../lib/adminAuth.js";
import {
  getInstagramMusicPreview,
  INSTAGRAM_MUSIC_CURSOR,
  InstagramPublishError,
  MAX_IMAGE_BYTES,
  prepareInstagramMedia,
  publishPreparedInstagramMedia,
  searchInstagramMusic,
} from "../lib/norQuranInstagramPublish.js";

const router = Router();
const maxBase64 = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const prepareSchema = z.object({
  format: z.enum(["square", "post", "story", "reel"]),
  image: z.string().min(8).max(maxBase64),
  caption: z.string().max(2200),
  altText: z.string().max(1000),
  audioId: z.string().regex(/^\d{1,30}$/).optional(),
}).refine(({ format, audioId }) => !audioId || format === "reel");

function failure(res: Response, error: unknown) {
  if (error instanceof InstagramPublishError) {
    return res.status(error.status).json({ message: error.message, canStartOver: error.canStartOver });
  }
  return res.status(502).json({ message: "Could not finish the Instagram request. Check the connection and try again." });
}

router.use(requireAdmin, (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
}, json({ limit: "11mb" }));

router.get("/music", async (req, res) => {
  const query = z.object({
    q: z.string().trim().max(100).default(""),
    type: z.enum(["music", "original_sound"]).default("music"),
    after: z.string().regex(INSTAGRAM_MUSIC_CURSOR).optional(),
  }).safeParse(req.query);
  if (!query.success) return res.status(400).json({ message: "Check the audio search and use up to 100 characters." });
  try {
    const { q, type, after } = query.data;
    return res.json(await searchInstagramMusic(q, type, after));
  } catch (error) {
    return failure(res, error);
  }
});

router.get("/music/:id/preview", async (req, res) => {
  if (!/^\d{1,30}$/.test(req.params.id)) return res.status(400).json({ message: "Invalid audio track." });
  try {
    const { type, bytes } = await getInstagramMusicPreview(req.params.id);
    return res.type(type).set("X-Content-Type-Options", "nosniff").send(bytes);
  } catch (error) {
    return failure(res, error);
  }
});

router.post("/prepare", async (req, res) => {
  const parsed = prepareSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Check the format, caption and image limits. Music is only supported on Reels." });
  }
  const { image: encoded, ...input } = parsed.data;
  if (encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    return res.status(400).json({ message: "The image could not be read as a JPEG." });
  }
  const image = Buffer.from(encoded, "base64");
  if (image.length > MAX_IMAGE_BYTES || image[0] !== 0xff || image[1] !== 0xd8 ||
    image[2] !== 0xff || image.at(-2) !== 0xff || image.at(-1) !== 0xd9) {
    return res.status(400).json({ message: "Instagram requires a JPEG under 8 MB." });
  }
  try {
    return res.json({ ticket: await prepareInstagramMedia({ ...input, image }) });
  } catch (error) {
    return failure(res, error);
  }
});

router.post("/publish", async (req, res) => {
  const ticket = z.string().min(1).max(2048).safeParse(req.body?.ticket);
  if (!ticket.success) return res.status(400).json({ message: "No Instagram publish session was provided." });
  try {
    const result = await publishPreparedInstagramMedia(ticket.data);
    return res.status(result.processing ? 202 : 200).json(result);
  } catch (error) {
    return failure(res, error);
  }
});

const handleBodyError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error?.type === "entity.too.large") {
    res.status(413).json({ message: "Instagram requires an image under 8 MB." });
  } else if (error?.type === "entity.parse.failed") {
    res.status(400).json({ message: "Could not read the Instagram publish request." });
  } else {
    next(error);
  }
};

router.use(handleBodyError);

export default router;
