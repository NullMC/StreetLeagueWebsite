/**
 * Street League: Cloudflare Worker in front of the static site.
 *
 * Every request goes straight to the static assets (dist/), except /media/*: those are the
 * images of the Supabase bucket "street-league-media", served from the Cloudflare cache.
 * Supabase is asked for a file only the first time a Cloudflare location needs it, so the
 * Supabase egress quota is no longer consumed by every page view.
 *
 * File names in the bucket are unique (a new upload always gets a new UUID), so a cached
 * file never changes and can be cached for a year.
 */
const MEDIA_ORIGIN = "https://jwlmfkhevrekggkvnqps.supabase.co/storage/v1/object/public/street-league-media/";
const YEAR = 31536000;
const SAFE_PATH = /^[A-Za-z0-9_-][A-Za-z0-9/_.-]*$/;

function plain(status, text, cacheControl) {
  return new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": cacheControl },
  });
}

async function serveMedia(request, url, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  let path;
  try {
    path = decodeURIComponent(url.pathname.slice("/media/".length));
  } catch {
    return plain(404, "Not found", "public, max-age=300");
  }
  if (!SAFE_PATH.test(path) || path.includes("..") || path.includes("//")) {
    return plain(404, "Not found", "public, max-age=300");
  }

  // The query string is ignored: one cache entry per file.
  const cacheKey = new Request(url.origin + "/media/" + path, { method: "GET" });
  const cache = caches.default;
  let response = await cache.match(cacheKey);

  if (!response) {
    let upstream;
    try {
      upstream = await fetch(MEDIA_ORIGIN + path);
    } catch {
      return plain(502, "Media non disponibile", "no-store");
    }
    const type = upstream.headers.get("Content-Type") || "";
    if (upstream.status === 200 && type.startsWith("image/")) {
      const headers = new Headers({
        "Content-Type": type,
        "Cache-Control": `public, max-age=${YEAR}, immutable`,
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        // Served from the site's own domain: an SVG must never run scripts here.
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      });
      const length = upstream.headers.get("Content-Length");
      if (length) headers.set("Content-Length", length);
      response = new Response(upstream.body, { status: 200, headers });
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
    } else if (upstream.status === 400 || upstream.status === 404) {
      // Supabase answers 400 for a missing object.
      return plain(404, "Not found", "public, max-age=300");
    } else {
      // Quota restriction (402), outage or anything else: never cached.
      return plain(502, "Media non disponibile", "no-store");
    }
  }

  return request.method === "HEAD" ? new Response(null, response) : response;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/media/")) return serveMedia(request, url, ctx);
    return env.ASSETS.fetch(request);
  },
};
