import { randomBytes } from "node:crypto";
import { Router, type CookieOptions } from "express";

import { adminHubConnectionsUrl } from "../lib/adminHub.js";
import {
  completeNorQuranMetaOAuth,
  createNorQuranMetaDialog,
  issueNorQuranOAuthTicket,
  NOR_QURAN_META_COOKIE,
  NOR_QURAN_META_PATH,
  norQuranMetaRedirect,
  OAUTH_WINDOW,
  verifyNorQuranOAuthTicket,
} from "../lib/norQuranMetaConnection.js";

const router = Router();

function browserCookie(redirect: URL): CookieOptions {
  return {
    httpOnly: true,
    secure: redirect.protocol === "https:",
    sameSite: "lax",
    path: `${NOR_QURAN_META_PATH}/callback`,
  };
}

function resultUrl(status: string) {
  const url = new URL(adminHubConnectionsUrl("nor-hedayah"));
  url.searchParams.set("meta", status);
  return url.href;
}

router.use((_req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  next();
});

router.get("/start", (req, res) => {
  const redirect = norQuranMetaRedirect();
  const ticket = typeof req.query.ticket === "string" ? req.query.ticket : "";
  if (!redirect || !verifyNorQuranOAuthTicket(ticket, "launch")) {
    return res.redirect(resultUrl("restart"));
  }
  const browser = randomBytes(32).toString("base64url");
  res.cookie(NOR_QURAN_META_COOKIE, browser, { ...browserCookie(redirect), maxAge: OAUTH_WINDOW });
  return res.redirect(createNorQuranMetaDialog(redirect, issueNorQuranOAuthTicket("callback", browser)));
});

router.get("/callback", async (req, res) => {
  const redirect = norQuranMetaRedirect();
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const browser = req.cookies?.[NOR_QURAN_META_COOKIE];
  if (!redirect || typeof browser !== "string" ||
    !verifyNorQuranOAuthTicket(state, "callback", browser)) {
    return res.redirect(resultUrl("restart"));
  }
  res.clearCookie(NOR_QURAN_META_COOKIE, browserCookie(redirect));

  const code = typeof req.query.code === "string" ? req.query.code : "";
  if (req.query.error || !code) return res.redirect(resultUrl("cancelled"));
  try {
    const saved = await completeNorQuranMetaOAuth(code, redirect);
    return res.redirect(resultUrl(saved ? "connected" : "account-not-found"));
  } catch {
    // Never echo provider or storage errors into a client URL.
    return res.redirect(resultUrl("failed"));
  }
});

export default router;
