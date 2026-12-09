import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && key);

/** Public URL prefix of the media bucket, as stored in the database. */
export const MEDIA_PUBLIC_PREFIX = url
  ? String(url).replace(/\/+$/, "") + "/storage/v1/object/public/street-league-media/"
  : "";

/**
 * Public pages load the bucket images through the site's own /media/ path (worker/index.js),
 * cached by Cloudflare, instead of straight from Supabase: this keeps the Supabase egress
 * quota for data only. The links are rewritten in the API responses, so every component
 * gets them without changes.
 *
 * The back office is left out: there the forms must keep reading and saving the original
 * Supabase links, which the media cleanup recognises.
 */
function proxiesMedia() {
  if (!MEDIA_PUBLIC_PREFIX || typeof window === "undefined") return false;
  if (import.meta.env.VITE_MEDIA_PROXY === "off") return false;
  return !window.location.pathname.startsWith("/admin");
}

const fetchWithMediaProxy: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const requestUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!response.ok || !requestUrl.includes("/rest/v1/") || !proxiesMedia()) return response;
  if (!(response.headers.get("Content-Type") ?? "").includes("json")) return response;
  const text = await response.text();
  const body = text.includes(MEDIA_PUBLIC_PREFIX)
    ? text.split(MEDIA_PUBLIC_PREFIX).join(window.location.origin + "/media/")
    : text;
  const headers = new Headers(response.headers);
  headers.delete("Content-Length");
  headers.delete("Content-Encoding");
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
};

export const supabase = supabaseConfigured
  ? createClient(url, key, { global: { fetch: fetchWithMediaProxy } })
  : null;
