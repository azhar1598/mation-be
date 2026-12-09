import { env } from "../config/env.js";

type TokenSource = "instagram-login" | "facebook-business";
export type MetaHost = "graph.instagram.com" | "graph.facebook.com";

type InstagramTokenResult =
  | { kind: "connected"; username: string; accountId: string; source: TokenSource }
  | { kind: "dns-failure"; host: MetaHost }
  | { kind: "invalid" | "wrong-account" | "timeout" | "unavailable" };

type GraphResponse = {
  id?: unknown;
  user_id?: unknown;
  username?: unknown;
  data?: { id?: unknown; username?: unknown }[];
  paging?: { next?: string; cursors?: { after?: string } };
  error?: { code?: number };
};

async function checkToken(token: string, facebookBusiness: boolean): Promise<InstagramTokenResult> {
  const host = facebookBusiness ? "graph.facebook.com" : "graph.instagram.com";
  const path = facebookBusiness ? "/v23.0/me/assigned_instagram_accounts" : "/v23.0/me";
  const url = new URL(path, `https://${host}`);
  url.searchParams.set("fields", facebookBusiness ? "id,username" : "user_id,username");
  const signal = AbortSignal.timeout(8_000);
  const cursors = new Set<string>();

  try {
    for (;;) {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        signal,
      });
      if (response.status === 401 || response.status === 403) return { kind: "invalid" };
      const result = await response.json() as GraphResponse | null;
      const code = result?.error?.code;
      if (code === 190 || code === 10 || code === 200 || (facebookBusiness && code === 100)) {
        return { kind: "invalid" };
      }
      if (!response.ok || !result || result.error) return { kind: "unavailable" };
      const accounts = facebookBusiness ? result.data : [{ id: result.user_id, username: result.username }];
      if (!Array.isArray(accounts)) return { kind: "unavailable" };
      const account = accounts.find(
        (item): item is { id: string; username: string } =>
          typeof item?.id === "string" && /^\d+$/.test(item.id) &&
          typeof item.username === "string" && item.username.toLowerCase() === env.norQuranInstagramUsername,
      );
      if (account) {
        return {
          kind: "connected",
          username: account.username,
          accountId: account.id,
          source: facebookBusiness ? "facebook-business" : "instagram-login",
        };
      }
      if (!facebookBusiness || !result.paging?.next) return { kind: "wrong-account" };
      const next = result.paging.cursors?.after;
      if (!next || cursors.has(next)) return { kind: "unavailable" };
      cursors.add(next);
      // Reconstruct paging on the known Graph host; never forward a token to a next URL.
      url.searchParams.set("after", next);
    }
  } catch (error) {
    if (error instanceof Error) {
      if (error.name === "TimeoutError") return { kind: "timeout" };
      const cause = error.cause;
      if (cause && typeof cause === "object" && "code" in cause &&
        (cause.code === "ENOTFOUND" || cause.code === "EAI_AGAIN")) {
        return { kind: "dns-failure", host };
      }
    }
    return { kind: "unavailable" };
  }
}

export async function checkNorQuranInstagramToken(): Promise<InstagramTokenResult> {
  const token = env.norQuranInstagramAccessToken;
  const likelyFacebook = token.startsWith("EA");
  const result = await checkToken(token, likelyFacebook);
  if (result.kind !== "invalid") return result;
  const alternate = await checkToken(token, !likelyFacebook);
  return alternate.kind === "connected" || alternate.kind === "wrong-account" ? alternate : result;
}
