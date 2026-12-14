import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Shared service-role client.
 * @supabase/realtime-js 2.120+ needs Node 22+ native WebSocket (see Dockerfile).
 */
export function createServiceSupabase(
  url: string,
  serviceKey: string,
): SupabaseClient {
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
