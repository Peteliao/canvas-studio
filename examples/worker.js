/**
 * Minimal Cloudflare Worker proxy for Canvas Studio's AI gateway.
 *
 * Why: browser pages cannot safely hide an API key, and many providers block
 * direct browser requests with CORS. This worker keeps the key server-side.
 *
 * Deploy:
 *   wrangler deploy examples/worker.js --name canvas-studio-proxy
 *
 * Environment variables / secrets:
 *   UPSTREAM_BASE          e.g. https://api.openai.com  (no /v1 suffix)
 *   UPSTREAM_API_KEY       provider API key (secret)
 *   UPSTREAM_AUTH_HEADER   authorization | api-key | x-api-key  (default authorization)
 *   UPSTREAM_AUTH_PREFIX   e.g. "Bearer " (default) or "" for x-api-key/api-key
 *   ALLOWED_ORIGIN         e.g. https://studio.example.com (default *)
 *   CLIENT_TOKEN           optional shared token, sent as x-client-token
 *   ALLOWED_UPSTREAM_HOSTS optional comma list for x-upstream-base overrides
 *
 * In Canvas Studio settings use:
 *   Base URL: https://<worker>.workers.dev/v1
 *   API Key:  the CLIENT_TOKEN value (or any placeholder if CLIENT_TOKEN is unset)
 *
 * Only OpenAI-compatible /chat/completions requests are proxied. Anthropic and
 * Gemini native protocols need a protocol-aware proxy instead.
 */

const MAX_BODY_BYTES = 512 * 1024;

const corsHeaders = (env) => ({
  "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-client-token, x-upstream-base",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
});

const json = (status, body, env, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(env),
      ...extraHeaders,
    },
  });

const parseAllowedHosts = (env) =>
  String(env.ALLOWED_UPSTREAM_HOSTS || "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);

export default {
  async fetch(request, env) {
    const headers = corsHeaders(env);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "POST") {
      return json(405, { error: { message: "Only POST is supported" } }, env);
    }

    const url = new URL(request.url);
    if (!/\/chat\/completions\/?$/.test(url.pathname)) {
      return json(404, { error: { message: "Only /chat/completions is proxied" } }, env);
    }

    if (env.CLIENT_TOKEN) {
      const token = request.headers.get("x-client-token") || "";
      if (token !== env.CLIENT_TOKEN) {
        return json(401, { error: { message: "Invalid client token" } }, env);
      }
    }

    let upstreamBase = String(env.UPSTREAM_BASE || "").replace(/\/+$/, "");
    const override = request.headers.get("x-upstream-base");
    if (override) {
      let overrideUrl;
      try {
        overrideUrl = new URL(override);
      } catch {
        return json(400, { error: { message: "Invalid x-upstream-base" } }, env);
      }
      const allowed = parseAllowedHosts(env);
      if (!allowed.includes(overrideUrl.hostname.toLowerCase())) {
        return json(403, { error: { message: "x-upstream-base host is not allowlisted" } }, env);
      }
      upstreamBase = `${overrideUrl.protocol}//${overrideUrl.host}`;
    }
    if (!upstreamBase) {
      return json(500, { error: { message: "UPSTREAM_BASE is not configured" } }, env);
    }

    const body = await request.text();
    if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) {
      return json(413, { error: { message: "Request body too large" } }, env);
    }

    const authHeader = String(env.UPSTREAM_AUTH_HEADER || "authorization").toLowerCase();
    const authPrefix = env.UPSTREAM_AUTH_PREFIX === undefined ? "Bearer " : String(env.UPSTREAM_AUTH_PREFIX);
    const outgoingHeaders = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (env.UPSTREAM_API_KEY) {
      outgoingHeaders[authHeader] = `${authPrefix}${env.UPSTREAM_API_KEY}`;
    }

    let upstream;
    try {
      upstream = await fetch(`${upstreamBase}${url.pathname}${url.search}`, {
        method: "POST",
        headers: outgoingHeaders,
        body,
      });
    } catch (error) {
      return json(
        502,
        { error: { message: `Upstream request failed: ${error instanceof Error ? error.message : String(error)}` } },
        env,
      );
    }

    const responseBody = await upstream.arrayBuffer();
    return new Response(responseBody, {
      status: upstream.status,
      headers: {
        ...corsHeaders(env),
        "Content-Type": upstream.headers.get("Content-Type") || "application/json",
      },
    });
  },
};
