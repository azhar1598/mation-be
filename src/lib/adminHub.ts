import { env } from "../config/env.js";

/** Central social ops UI (admin-hub). Operators never use each brand's public site for admin. */
export function adminHubConnectionsPath(profileId = "podverdict"): string {
  return `/p/${profileId}/connections`;
}

export function adminHubConnectionsUrl(profileId = "podverdict"): string {
  const base = env.adminHubUrl.replace(/\/$/, "");
  return `${base}${adminHubConnectionsPath(profileId)}`;
}