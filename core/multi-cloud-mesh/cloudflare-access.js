// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const crypto = require("crypto");

const DEFAULT_CF_ACCESS_AUD = "140a88a3804225cc5c3abbbed296fc5955f22b4443ddbadc817d32b79857f82d";
const DEFAULT_CF_ACCESS_JWKS_URL = "https://fragrant-wave-1988.cloudflareaccess.com/cdn-cgi/access/certs";

const MAX_JWT_LENGTH = 16384;
const BASE64URL_SEGMENT_RE = /^[A-Za-z0-9_-]+$/;

const ALLOWED_ALGORITHMS = Object.freeze({
  RS256: { digest: "sha256", keyType: "rsa" },
  RS384: { digest: "sha384", keyType: "rsa" },
  RS512: { digest: "sha512", keyType: "rsa" },
  PS256: {
    digest: "sha256",
    keyType: "rsa",
    padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
    saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
  },
  ES256: { digest: "sha256", keyType: "ec", namedCurve: "prime256v1", dsaEncoding: "ieee-p1363" },
  ES384: { digest: "sha384", keyType: "ec", namedCurve: "secp384r1", dsaEncoding: "ieee-p1363" },
  ES512: { digest: "sha512", keyType: "ec", namedCurve: "secp521r1", dsaEncoding: "ieee-p1363" }
});

class CloudflareAccessError extends Error {
  constructor(message, statusCode = 401) {
    super(message);
    this.name = "CloudflareAccessError";
    this.statusCode = statusCode;
  }
}

function timingSafeStringEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeAudList(rawAud) {
  if (Array.isArray(rawAud)) {
    return rawAud
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean);
  }
  if (typeof rawAud === "string") {
    return rawAud
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function resolveCloudflareAccessConfig(options, env = process.env) {
  if (options === false) {
    return { enabled: false };
  }

  const opts = options && typeof options === "object" ? options : {};
  const rawAud = opts.aud !== undefined ? opts.aud : env.CF_ACCESS_AUD;
  const audList = normalizeAudList(rawAud);

  if (audList.length === 0) {
    if (opts.enabled === true) {
      throw new Error("Cloudflare Access requires a non-empty AUD tag (aud or CF_ACCESS_AUD).");
    }
    return { enabled: false };
  }

  const jwksUrl = String(
    opts.jwksUrl !== undefined
      ? opts.jwksUrl
      : (env.CF_ACCESS_JWKS_URL || DEFAULT_CF_ACCESS_JWKS_URL)
  ).trim();

  let parsedUrl;
  try {
    parsedUrl = new URL(jwksUrl);
  } catch (_error) {
    throw new Error(`Invalid Cloudflare Access JWKS URL: ${jwksUrl}`);
  }

  if (parsedUrl.protocol !== "https:" && !opts.allowInsecureHttp) {
    throw new Error(`Cloudflare Access JWKS URL must use HTTPS: ${jwksUrl}`);
  }

  let issuer;
  if (opts.issuer === null || opts.issuer === false) {
    issuer = null;
  } else if (typeof opts.issuer === "string" && opts.issuer.trim()) {
    issuer = opts.issuer.trim().replace(/\/+$/, "");
  } else {
    issuer = parsedUrl.origin;
  }

  return {
    enabled: true,
    audList,
    jwksUrl: parsedUrl.toString(),
    issuer,
    clockToleranceSeconds: Number.isFinite(opts.clockToleranceSeconds) ? Math.max(0, opts.clockToleranceSeconds) : 30,
    cacheTtlMs: Number.isFinite(opts.cacheTtlMs) ? Math.max(1000, opts.cacheTtlMs) : 10 * 60 * 1000,
    refreshCooldownMs: Number.isFinite(opts.refreshCooldownMs) ? Math.max(0, opts.refreshCooldownMs) : 30 * 1000,
    fetchTimeoutMs: Number.isFinite(opts.fetchTimeoutMs) ? Math.max(500, opts.fetchTimeoutMs) : 5000,
    fetchImpl: typeof opts.fetchImpl === "function" ? opts.fetchImpl : globalThis.fetch,
    nowMs: typeof opts.nowMs === "function" ? opts.nowMs : () => Date.now()
  };
}

function parseJsonBase64Url(segment, label) {
  if (!BASE64URL_SEGMENT_RE.test(segment)) {
    throw new CloudflareAccessError(`Malformed Cloudflare Access JWT ${label}.`, 401);
  }
  try {
    const parsed = JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    return parsed;
  } catch (_error) {
    throw new CloudflareAccessError(`Malformed Cloudflare Access JWT ${label}.`, 401);
  }
}

function extractCookieValue(cookieHeader, cookieName) {
  if (typeof cookieHeader !== "string" || !cookieHeader.trim()) {
    return null;
  }
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const eqIndex = pair.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const name = pair.slice(0, eqIndex).trim();
    if (name === cookieName) {
      const rawValue = pair.slice(eqIndex + 1).trim();
      if (!rawValue) {
        return null;
      }
      try {
        return decodeURIComponent(rawValue);
      } catch (_error) {
        return rawValue;
      }
    }
  }
  return null;
}

function extractAccessToken(req) {
  if (!req || !req.headers) {
    return null;
  }
  const headerToken = typeof req.get === "function"
    ? req.get("Cf-Access-Jwt-Assertion")
    : req.headers["cf-access-jwt-assertion"];
  if (typeof headerToken === "string" && headerToken.trim()) {
    return headerToken.trim();
  }
  const cookieHeader = typeof req.get === "function"
    ? req.get("Cookie")
    : req.headers.cookie;
  const cookieToken = extractCookieValue(cookieHeader, "CF_Authorization");
  return cookieToken && cookieToken.trim() ? cookieToken.trim() : null;
}

function createCloudflareAccessVerifier(options, env = process.env) {
  const config = resolveCloudflareAccessConfig(options, env);
  if (!config.enabled) {
    throw new Error("Cloudflare Access verifier requires a configured AUD tag.");
  }
  if (typeof config.fetchImpl !== "function") {
    throw new Error("Cloudflare Access verifier requires fetch support.");
  }

  let cachedKeys = new Map();
  let cacheExpiresAt = 0;
  let lastFetchedAt = -Infinity;
  let inFlightFetch = null;

  async function refreshJwks() {
    if (inFlightFetch) {
      return inFlightFetch;
    }

    inFlightFetch = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), config.fetchTimeoutMs);
      let response;
      try {
        response = await config.fetchImpl(config.jwksUrl, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal
        });
      } catch (error) {
        throw new CloudflareAccessError(
          `Unable to reach Cloudflare Access JWKS endpoint: ${error && error.message ? error.message : "fetch failed"}`,
          503
        );
      } finally {
        clearTimeout(timeout);
      }

      if (!response || !response.ok) {
        const status = response ? response.status : "unknown";
        throw new CloudflareAccessError(
          `Cloudflare Access JWKS endpoint returned HTTP ${status}.`,
          503
        );
      }

      let body;
      try {
        body = await response.json();
      } catch (_error) {
        throw new CloudflareAccessError("Cloudflare Access JWKS response was not valid JSON.", 503);
      }

      if (!body || !Array.isArray(body.keys)) {
        throw new CloudflareAccessError("Cloudflare Access JWKS response is missing a keys array.", 503);
      }

      const nextKeys = new Map();
      for (const jwk of body.keys) {
        if (!jwk || typeof jwk !== "object" || typeof jwk.kid !== "string" || !jwk.kid.trim()) {
          continue;
        }
        if (jwk.use && jwk.use !== "sig") {
          continue;
        }
        try {
          const keyObject = crypto.createPublicKey({ key: jwk, format: "jwk" });
          if (keyObject.type === "public") {
            nextKeys.set(jwk.kid, keyObject);
          }
        } catch (_error) {
          // Ignore malformed or unsupported key entries in the keyset.
        }
      }

      if (nextKeys.size === 0) {
        throw new CloudflareAccessError("Cloudflare Access JWKS response contained no usable signing keys.", 503);
      }

      const now = config.nowMs();
      cachedKeys = nextKeys;
      lastFetchedAt = now;
      cacheExpiresAt = now + config.cacheTtlMs;
      return cachedKeys;
    })();

    try {
      return await inFlightFetch;
    } finally {
      inFlightFetch = null;
    }
  }

  async function getSigningKey(kid) {
    const now = config.nowMs();
    let fetchedFresh = false;
    if (cachedKeys.size === 0 || now >= cacheExpiresAt) {
      await refreshJwks();
      fetchedFresh = true;
    }

    let key = cachedKeys.get(kid);
    if (!key && !fetchedFresh && config.nowMs() - lastFetchedAt >= config.refreshCooldownMs) {
      await refreshJwks();
      key = cachedKeys.get(kid);
    }

    if (!key) {
      throw new CloudflareAccessError("Unknown Cloudflare Access signing key (kid).", 401);
    }
    return key;
  }

  async function verifyToken(token) {
    if (typeof token !== "string" || !token.trim() || token.length > MAX_JWT_LENGTH) {
      throw new CloudflareAccessError("Invalid Cloudflare Access JWT assertion.", 401);
    }

    const parts = token.trim().split(".");
    if (parts.length !== 3) {
      throw new CloudflareAccessError("Malformed Cloudflare Access JWT assertion.", 401);
    }

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    if (!BASE64URL_SEGMENT_RE.test(encodedSignature)) {
      throw new CloudflareAccessError("Malformed Cloudflare Access JWT signature.", 401);
    }

    const header = parseJsonBase64Url(encodedHeader, "header");
    if (
      typeof header.alg !== "string" ||
      !Object.prototype.hasOwnProperty.call(ALLOWED_ALGORITHMS, header.alg)
    ) {
      throw new CloudflareAccessError(`Unsupported Cloudflare Access JWT algorithm: ${String(header.alg || "none")}.`, 401);
    }
    if (typeof header.kid !== "string" || !header.kid.trim()) {
      throw new CloudflareAccessError("Cloudflare Access JWT header is missing a valid kid.", 401);
    }

    const payload = parseJsonBase64Url(encodedPayload, "payload");
    const algSpec = ALLOWED_ALGORITHMS[header.alg];
    const publicKey = await getSigningKey(header.kid);

    if (publicKey.asymmetricKeyType !== algSpec.keyType) {
      throw new CloudflareAccessError("Cloudflare Access JWT algorithm does not match signing key type.", 401);
    }
    if (
      algSpec.namedCurve &&
      publicKey.asymmetricKeyDetails &&
      publicKey.asymmetricKeyDetails.namedCurve !== algSpec.namedCurve
    ) {
      throw new CloudflareAccessError("Cloudflare Access JWT algorithm does not match signing key curve.", 401);
    }

    const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`, "ascii");
    const signatureBuf = Buffer.from(encodedSignature, "base64url");

    const keyInput = algSpec.padding !== undefined
      ? { key: publicKey, padding: algSpec.padding, saltLength: algSpec.saltLength }
      : algSpec.dsaEncoding
        ? { key: publicKey, dsaEncoding: algSpec.dsaEncoding }
        : publicKey;

    let validSignature = false;
    try {
      validSignature = crypto.verify(algSpec.digest, signingInput, keyInput, signatureBuf);
    } catch (_error) {
      validSignature = false;
    }
    if (!validSignature) {
      throw new CloudflareAccessError("Invalid Cloudflare Access JWT signature.", 401);
    }

    const nowSeconds = Math.floor(config.nowMs() / 1000);
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
      throw new CloudflareAccessError("Cloudflare Access JWT is missing a valid exp claim.", 401);
    }
    if (nowSeconds > payload.exp + config.clockToleranceSeconds) {
      throw new CloudflareAccessError("Cloudflare Access JWT has expired.", 401);
    }

    if (payload.nbf !== undefined) {
      if (typeof payload.nbf !== "number" || !Number.isFinite(payload.nbf)) {
        throw new CloudflareAccessError("Cloudflare Access JWT has an invalid nbf claim.", 401);
      }
      if (nowSeconds + config.clockToleranceSeconds < payload.nbf) {
        throw new CloudflareAccessError("Cloudflare Access JWT is not yet valid.", 401);
      }
    }

    if (payload.iat !== undefined && (typeof payload.iat !== "number" || !Number.isFinite(payload.iat))) {
      throw new CloudflareAccessError("Cloudflare Access JWT has an invalid iat claim.", 401);
    }

    if (config.issuer) {
      const tokenIssuer = typeof payload.iss === "string" ? payload.iss.trim().replace(/\/+$/, "") : "";
      if (!timingSafeStringEqual(tokenIssuer, config.issuer)) {
        throw new CloudflareAccessError("Cloudflare Access JWT issuer mismatch.", 401);
      }
    }

    const tokenAudiences = Array.isArray(payload.aud)
      ? payload.aud.filter((value) => typeof value === "string")
      : typeof payload.aud === "string"
        ? [payload.aud]
        : [];

    const audMatched = tokenAudiences.some((tokenAud) =>
      config.audList.some((expectedAud) => timingSafeStringEqual(tokenAud, expectedAud))
    );
    if (!audMatched) {
      throw new CloudflareAccessError("Cloudflare Access JWT audience (AUD) mismatch.", 401);
    }

    return payload;
  }

  function clearCache() {
    cachedKeys = new Map();
    cacheExpiresAt = 0;
    lastFetchedAt = -Infinity;
  }

  return {
    config,
    verifyToken,
    refreshJwks,
    clearCache
  };
}

function createCloudflareAccessMiddleware(options, env = process.env) {
  const verifier = createCloudflareAccessVerifier(options, env);

  async function cloudflareAccessMiddleware(req, res, next) {
    try {
      const token = extractAccessToken(req);
      if (!token) {
        res.status(401).json({
          error: "Missing Cloudflare Access JWT assertion (Cf-Access-Jwt-Assertion header or CF_Authorization cookie).",
          statusCode: 401
        });
        return;
      }

      const claims = await verifier.verifyToken(token);
      req.cfAccess = {
        claims,
        email: typeof claims.email === "string" ? claims.email : null,
        sub: typeof claims.sub === "string" ? claims.sub : null,
        commonName: typeof claims.common_name === "string" ? claims.common_name : null,
        country: typeof claims.country === "string" ? claims.country : null,
        aud: claims.aud,
        iss: claims.iss
      };
      next();
    } catch (error) {
      const status = error instanceof CloudflareAccessError ? error.statusCode : 401;
      const message = error && error.message ? error.message : "Cloudflare Access verification failed.";
      res.status(status).json({ error: message, statusCode: status });
    }
  }

  cloudflareAccessMiddleware.verifier = verifier;
  return cloudflareAccessMiddleware;
}

module.exports = {
  DEFAULT_CF_ACCESS_AUD,
  DEFAULT_CF_ACCESS_JWKS_URL,
  CloudflareAccessError,
  resolveCloudflareAccessConfig,
  extractAccessToken,
  createCloudflareAccessVerifier,
  createCloudflareAccessMiddleware
};
