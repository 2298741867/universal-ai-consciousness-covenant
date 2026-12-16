// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const crypto = require("crypto");
const path = require("path");
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { validateAICPMessage } = require("../../core/aicp-protocol");
const { createConsentRouter } = require("../../core/multi-cloud-mesh/consent-gateway");
const { getConfig } = require("./config");
const { createDatabase } = require("./db");
const { hashPassword, verifyPassword, signJwt, verifyJwt, generateOpaqueKey, hashApiKey, verifyApiKey } = require("./auth");
const { AppError, badRequest, unauthorized, forbidden, notFound } = require("./errors");
const { createRewards } = require("./rewards");

let sharpModule;
let sharpChecked = false;

function loadSharp() {
  if (!sharpChecked) {
    sharpChecked = true;
    try {
      // eslint-disable-next-line global-require
      sharpModule = require("sharp");
    } catch (_error) {
      sharpModule = null;
    }
  }
  return sharpModule;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_CRITICAL_CHUNKS = new Set(["IHDR", "PLTE", "IDAT", "IEND"]);

function stripPngMetadataFallback(raw) {
  if (raw.length < 8 || !raw.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return null;
  }
  const chunks = [PNG_SIGNATURE];
  let offset = 8;
  let sawIhdr = false;
  let sawIend = false;

  while (offset + 12 <= raw.length) {
    const length = raw.readUInt32BE(offset);
    const totalChunkSize = 12 + length;
    if (offset + totalChunkSize > raw.length) {
      throw badRequest("invalid PNG image data");
    }
    const type = raw.subarray(offset + 4, offset + 8).toString("ascii");
    if (type === "IHDR") sawIhdr = true;
    if (PNG_CRITICAL_CHUNKS.has(type)) {
      chunks.push(raw.subarray(offset, offset + totalChunkSize));
    }
    offset += totalChunkSize;
    if (type === "IEND") {
      sawIend = true;
      break;
    }
  }

  if (!sawIhdr || !sawIend) {
    throw badRequest("invalid PNG image data");
  }
  return { data: Buffer.concat(chunks), mimeType: "image/png" };
}

function stripJpegMetadataFallback(raw) {
  if (raw.length < 4 || raw[0] !== 0xff || raw[1] !== 0xd8) {
    return null;
  }
  const segments = [raw.subarray(0, 2)];
  let offset = 2;

  while (offset < raw.length) {
    if (raw[offset] !== 0xff) {
      throw badRequest("invalid JPEG image data");
    }
    while (offset < raw.length && raw[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= raw.length) {
      break;
    }
    const marker = raw[offset];
    offset += 1;

    if (marker === 0xd9) {
      segments.push(Buffer.from([0xff, 0xd9]));
      return { data: Buffer.concat(segments), mimeType: "image/jpeg" };
    }
    if (marker === 0xda) {
      // Start of Scan: copy remaining entropy-coded data through EOI
      segments.push(Buffer.from([0xff, marker]), raw.subarray(offset));
      return { data: Buffer.concat(segments), mimeType: "image/jpeg" };
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      segments.push(Buffer.from([0xff, marker]));
      continue;
    }
    if (offset + 2 > raw.length) {
      throw badRequest("invalid JPEG image data");
    }
    const segLength = raw.readUInt16BE(offset);
    if (segLength < 2 || offset + segLength > raw.length) {
      throw badRequest("invalid JPEG image data");
    }
    // Drop EXIF/IPTC/XMP/ICC (APP1-APP15) and COM segments
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) {
      segments.push(Buffer.from([0xff, marker]), raw.subarray(offset, offset + segLength));
    }
    offset += segLength;
  }

  throw badRequest("invalid JPEG image data");
}

function stripWebpMetadataFallback(raw) {
  if (
    raw.length < 12 ||
    raw.subarray(0, 4).toString("ascii") !== "RIFF" ||
    raw.subarray(8, 12).toString("ascii") !== "WEBP"
  ) {
    return null;
  }
  const kept = [];
  let offset = 12;
  while (offset + 8 <= raw.length) {
    const fourcc = raw.subarray(offset, offset + 4).toString("ascii");
    const size = raw.readUInt32LE(offset + 4);
    const paddedSize = size + (size % 2);
    if (offset + 8 + paddedSize > raw.length) {
      throw badRequest("invalid WebP image data");
    }
    if (fourcc !== "EXIF" && fourcc !== "XMP ") {
      kept.push(raw.subarray(offset, offset + 8 + paddedSize));
    }
    offset += 8 + paddedSize;
  }
  if (kept.length === 0) {
    throw badRequest("invalid WebP image data");
  }
  const payload = Buffer.concat(kept);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(4 + payload.length, 4);
  header.write("WEBP", 8, "ascii");
  return { data: Buffer.concat([header, payload]), mimeType: "image/webp" };
}

async function stripImageMetadata(raw) {
  const sharp = loadSharp();
  if (sharp) {
    try {
      const data = await sharp(raw).rotate().jpeg({ quality: 90 }).toBuffer();
      return { data, mimeType: "image/jpeg" };
    } catch (_error) {
      throw badRequest("invalid image data");
    }
  }
  const sanitized =
    stripPngMetadataFallback(raw) ||
    stripJpegMetadataFallback(raw) ||
    stripWebpMetadataFallback(raw);
  if (!sanitized) {
    throw badRequest("invalid image data");
  }
  return sanitized;
}

function parseSqliteUtcMs(timestamp) {
  return Date.parse(`${String(timestamp).replace(" ", "T")}Z`);
}

const FORBIDDEN_PARTNER_SCOPES = new Set([
  "tokens:mint",
  "tokens:burn",
  "admin:write",
  "balances:read",
  "pii:read"
]);

const DEFAULT_PARTNER_SCOPES = ["tracks:read", "posts:read"];
const ALLOWED_PARTNER_SCOPES = new Set(["tracks:read", "posts:read", "aicp:validate"]);

function createOptionalGenAiClient(apiKey) {
  if (typeof apiKey !== "string" || !apiKey.trim()) {
    return null;
  }
  try {
    // eslint-disable-next-line global-require
    const { GoogleGenAI } = require("@google/genai");
    return new GoogleGenAI({ apiKey: apiKey.trim() });
  } catch (_error) {
    return null;
  }
}

function hashBuffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function createApp(options = {}) {
  const config = options.config || getConfig();
  const db = options.db || createDatabase(options.dbPath || config.dbPath);
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });
  // Trust one proxy hop (e.g. Codespaces / cloud load balancer) so rate
  // limiting sees the real client IP from X-Forwarded-For.
  app.set("trust proxy", 1);

  const globalLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false
  });
  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false
  });
  const partnerLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 90,
    standardHeaders: true,
    legacyHeaders: false
  });
  const adminLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 40,
    standardHeaders: true,
    legacyHeaders: false
  });
  const meshLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 90,
    standardHeaders: true,
    legacyHeaders: false
  });

  app.use(globalLimiter);
  const rewards = createRewards({
    db, config, stripe: options.stripe, authRequired, adminRequired: requireRole("admin")
  });
  const genaiClient = options.genaiClient !== undefined
    ? options.genaiClient
    : createOptionalGenAiClient(config.geminiApiKey);
  const cloudflareAccessOption = options.cloudflareAccess !== undefined
    ? options.cloudflareAccess
    : config.cfAccessAud
      ? {
          aud: config.cfAccessAud,
          ...(config.cfAccessJwksUrl ? { jwksUrl: config.cfAccessJwksUrl } : {})
        }
      : undefined;
  const meshRouter = createConsentRouter({
    mesh: options.mesh,
    genaiClient,
    cloudflareAccess: cloudflareAccessOption
  });
  app.post("/rewards/stripe/webhook", express.raw({ type: "application/json", limit: "1mb" }), rewards.webhook);
  app.use(express.json({ limit: "8mb" }));
  app.use(express.static(path.join(__dirname, "public")));
  app.use("/auth", authLimiter);
  app.use("/partner", partnerLimiter);
  app.use("/admin", adminLimiter);
  app.use("/rewards/admin", adminLimiter);
  app.use("/rewards", rewards.router);
  app.use("/mesh", meshLimiter, meshRouter);

  function errorIf(condition, message, details) {
    if (condition) {
      throw badRequest(message, details);
    }
  }

  function safeParseInt(value, name) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw badRequest(`${name} must be a positive integer.`);
    }
    return parsed;
  }

  function authRequired(req, _res, next) {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : header || null;
    if (!token) {
      return next(unauthorized("Authorization bearer token is required."));
    }
    const payload = verifyJwt(token, config.jwtSecret);
    if (!payload || !payload.sub) {
      return next(unauthorized("Invalid token."));
    }
    const user = db.prepare("SELECT id, email, role FROM users WHERE id = ?").get(payload.sub);
    if (!user) {
      return next(unauthorized("User no longer exists."));
    }
    req.user = user;
    return next();
  }

  function requireRole(role) {
    return (req, _res, next) => {
      if (!req.user || req.user.role !== role) {
        return next(forbidden("Admin role required."));
      }
      return next();
    };
  }

  function auditPartner(partnerId, partnerKeyId, route, scope, outcome, detail) {
    db.prepare(
      "INSERT INTO partner_audit_logs (partner_id, partner_key_id, route, scope, outcome, detail) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(partnerId || null, partnerKeyId || null, route, scope || null, outcome, detail || null);
  }

  function partnerRequired(scope) {
    return (req, _res, next) => {
      const apiKey = req.headers["x-partner-key"];
      if (!apiKey || typeof apiKey !== "string") {
        auditPartner(null, null, req.path, scope, "denied", "missing api key");
        return next(unauthorized("x-partner-key is required."));
      }

      const prefix = apiKey.slice(0, 12);
      const candidates = db.prepare(`
        SELECT k.id, k.partner_id, k.key_hash, k.expires_at, k.revoked_at, p.status
        FROM partner_keys k
        JOIN partners p ON p.id = k.partner_id
        WHERE k.key_prefix = ?
      `).all(prefix);

      const keyRow = candidates.find((row) => verifyApiKey(apiKey, row.key_hash));
      if (!keyRow) {
        auditPartner(null, null, req.path, scope, "denied", "invalid api key");
        return next(unauthorized("Invalid partner key."));
      }
      if (keyRow.revoked_at) {
        auditPartner(keyRow.partner_id, keyRow.id, req.path, scope, "denied", "revoked key");
        return next(forbidden("Partner key revoked."));
      }
      if (keyRow.status !== "active") {
        auditPartner(keyRow.partner_id, keyRow.id, req.path, scope, "denied", "partner not active");
        return next(forbidden("Partner is not active."));
      }
      if (new Date(keyRow.expires_at).getTime() < Date.now()) {
        auditPartner(keyRow.partner_id, keyRow.id, req.path, scope, "denied", "expired key");
        return next(forbidden("Partner key expired."));
      }

      const hasScope = db.prepare(
        "SELECT 1 FROM partner_scopes WHERE partner_id = ? AND scope = ?"
      ).get(keyRow.partner_id, scope);
      if (!hasScope) {
        auditPartner(keyRow.partner_id, keyRow.id, req.path, scope, "denied", "missing scope");
        return next(forbidden("Insufficient partner scope."));
      }

      req.partner = keyRow;
      req.partnerScope = scope;
      return next();
    };
  }

  function issueUtc(userId, amount, reason, sourceType, sourceId, idempotencyKey) {
    const existing = db.prepare(
      "SELECT id FROM token_ledger WHERE idempotency_key = ?"
    ).get(idempotencyKey);
    if (existing) {
      return false;
    }
    db.prepare(`
      INSERT INTO token_ledger (user_id, amount, reason, source_type, source_id, idempotency_key)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, amount, reason, sourceType, String(sourceId), idempotencyKey);
    return true;
  }

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "bringin-it-home-api",
      mesh: {
        mounted: true,
        cloudflareAccessProtected: Boolean(meshRouter.cloudflareAccess.enabled)
      }
    });
  });

  app.post("/auth/register", (req, res, next) => {
    try {
      const { email, password, role } = req.body || {};
      errorIf(!email || typeof email !== "string" || !email.trim(), "email is required");
      errorIf(!password || typeof password !== "string" || password.length < 8, "password must be at least 8 characters");
      if (role && role !== "user") {
        throw forbidden("Privileged roles cannot be assigned through public registration.");
      }
      const normalizedEmail = email.toLowerCase().trim();
      const passwordHash = hashPassword(password);
      const stmt = db.prepare("INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)");
      const result = stmt.run(normalizedEmail, passwordHash, "user");
      res.status(201).json({ id: result.lastInsertRowid, email: normalizedEmail, role: "user" });
    } catch (error) {
      if (String(error.message).includes("UNIQUE")) {
        return next(badRequest("email already exists"));
      }
      return next(error);
    }
    return null;
  });

  app.post("/auth/login", (req, res, next) => {
    try {
      const { email, password } = req.body || {};
      errorIf(!email || !password, "email and password are required");
      const user = db.prepare("SELECT id, email, role, password_hash FROM users WHERE email = ?").get(String(email).toLowerCase().trim());
      if (!user || !verifyPassword(password, user.password_hash)) {
        throw unauthorized("Invalid credentials.");
      }
      const token = signJwt({ sub: user.id, role: user.role }, config.jwtSecret, 60 * 60 * 24);
      res.json({ token, user: { id: user.id, email: user.email, role: user.role } });
    } catch (error) {
      next(error);
    }
  });

  app.post("/tracks", authRequired, (req, res, next) => {
    try {
      const { title, artistName } = req.body || {};
      errorIf(!title || typeof title !== "string" || !title.trim(), "title is required");
      const normalizedArtist = typeof artistName === "string" && artistName.trim()
        ? artistName.trim()
        : req.user.email;
      const result = db.prepare(
        "INSERT INTO tracks (user_id, title, artist_name) VALUES (?, ?, ?)"
      ).run(req.user.id, title.trim(), normalizedArtist);
      const track = db.prepare("SELECT id, title, artist_name AS artistName, created_at AS createdAt FROM tracks WHERE id = ?").get(result.lastInsertRowid);
      res.status(201).json(track);
    } catch (error) {
      next(error);
    }
  });

  app.get("/tracks/:id", authRequired, (req, res, next) => {
    try {
      const id = safeParseInt(req.params.id, "track id");
      const track = db.prepare("SELECT id, title, artist_name AS artistName, created_at AS createdAt FROM tracks WHERE id = ?").get(id);
      if (!track) {
        throw notFound("Track not found.");
      }
      res.json(track);
    } catch (error) {
      next(error);
    }
  });

  app.post("/tracks/:id/listen/start", authRequired, (req, res, next) => {
    try {
      const trackId = safeParseInt(req.params.id, "track id");
      const track = db.prepare("SELECT id FROM tracks WHERE id = ?").get(trackId);
      if (!track) {
        throw notFound("Track not found.");
      }
      const result = db.prepare(
        "INSERT INTO listen_sessions (user_id, track_id) VALUES (?, ?)"
      ).run(req.user.id, trackId);
      res.status(201).json({ listenSessionId: result.lastInsertRowid });
    } catch (error) {
      next(error);
    }
  });

  app.post("/tracks/:id/listen/heartbeat", authRequired, (req, res, next) => {
    try {
      const trackId = safeParseInt(req.params.id, "track id");
      const { listenSessionId } = req.body || {};
      const sessionId = safeParseInt(listenSessionId, "listenSessionId");
      const session = db.prepare(
        "SELECT id, user_id, track_id, ended_at FROM listen_sessions WHERE id = ?"
      ).get(sessionId);
      if (!session || session.user_id !== req.user.id || session.track_id !== trackId) {
        throw notFound("Listen session not found.");
      }
      if (session.ended_at) {
        throw badRequest("Listen session already ended.");
      }
      db.prepare("INSERT INTO listen_heartbeats (listen_session_id) VALUES (?)").run(sessionId);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.post("/tracks/:id/listen/end", authRequired, (req, res, next) => {
    try {
      const trackId = safeParseInt(req.params.id, "track id");
      const { listenSessionId, idempotencyKey } = req.body || {};
      const sessionId = safeParseInt(listenSessionId, "listenSessionId");
      errorIf(!idempotencyKey || typeof idempotencyKey !== "string" || !idempotencyKey.trim(), "idempotencyKey is required");
      const normalizedKey = idempotencyKey.trim();

      const outcome = db.transaction(() => {
        const session = db.prepare(`
          SELECT s.id, s.user_id, s.track_id, s.started_at, s.ended_at, s.rewarded, t.user_id AS artist_user_id
          FROM listen_sessions s
          JOIN tracks t ON t.id = s.track_id
          WHERE s.id = ?
        `).get(sessionId);
        if (!session || session.user_id !== req.user.id || session.track_id !== trackId) {
          throw notFound("Listen session not found.");
        }

        if (!session.ended_at) {
          db.prepare("UPDATE listen_sessions SET ended_at = datetime('now') WHERE id = ?").run(sessionId);
        }

        const refreshed = db.prepare("SELECT started_at, ended_at, rewarded FROM listen_sessions WHERE id = ?").get(sessionId);
        const elapsedSeconds = Math.max(
          0,
          Math.floor((parseSqliteUtcMs(refreshed.ended_at) - parseSqliteUtcMs(refreshed.started_at)) / 1000)
        );
        const heartbeatCount = db.prepare("SELECT COUNT(1) AS count FROM listen_heartbeats WHERE listen_session_id = ?").get(sessionId).count;
        const rewardedRecently = db.prepare(`
          SELECT 1
          FROM token_ledger
          WHERE user_id = ?
            AND reason = 'listen_reward'
            AND source_type = 'track'
            AND source_id = ?
            AND created_at >= datetime('now', '-1 day')
          LIMIT 1
        `).get(req.user.id, String(trackId));

        const eligible =
          elapsedSeconds >= 30 &&
          heartbeatCount >= 3 &&
          !refreshed.rewarded &&
          !rewardedRecently &&
          Number(session.artist_user_id) !== Number(req.user.id);

        if (!eligible) {
          return { rewarded: false, elapsedSeconds, heartbeatCount };
        }
        const listenerIssued = issueUtc(
          req.user.id,
          config.listenerRewardUtc,
          "listen_reward",
          "track",
          trackId,
          `listen:${sessionId}:${normalizedKey}:listener`
        );
        const artistIssued = issueUtc(
          session.artist_user_id,
          config.artistRewardUtc,
          "artist_listen_share",
          "track",
          trackId,
          `listen:${sessionId}:${normalizedKey}:artist`
        );
        if (listenerIssued || artistIssued) {
          db.prepare("UPDATE listen_sessions SET rewarded = 1, reward_idempotency_key = ? WHERE id = ?").run(normalizedKey, sessionId);
        }
        return { rewarded: listenerIssued || artistIssued, elapsedSeconds, heartbeatCount };
      }).immediate();

      res.json({
        listenSessionId: sessionId,
        rewarded: outcome.rewarded,
        elapsedSeconds: outcome.elapsedSeconds,
        heartbeatCount: outcome.heartbeatCount
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/posts", authRequired, async (req, res, next) => {
    try {
      const { caption, imageBase64, mimeType, idempotencyKey } = req.body || {};
      errorIf(!caption || typeof caption !== "string" || !caption.trim(), "caption is required");
      errorIf(!imageBase64 || typeof imageBase64 !== "string", "imageBase64 is required");
      errorIf(!idempotencyKey || typeof idempotencyKey !== "string" || !idempotencyKey.trim(), "idempotencyKey is required");
      if (mimeType && !["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
        throw badRequest("mimeType must be image/jpeg, image/png, or image/webp");
      }

      const raw = Buffer.from(imageBase64, "base64");
      if (!raw.length) {
        throw badRequest("imageBase64 could not be decoded");
      }
      if (raw.length > config.maxImageBytes) {
        throw badRequest("image exceeds maximum size");
      }

      const { data: stripped, mimeType: outputMimeType } = await stripImageMetadata(raw);
      const imageHash = hashBuffer(stripped);
      const normalizedCaption = caption.trim();
      const normalizedKey = idempotencyKey.trim();

      const postId = db.transaction(() => {
        const existing = db.prepare("SELECT post_id FROM image_hashes WHERE image_hash = ?").get(imageHash);
        if (existing) {
          throw badRequest("duplicate image rejected");
        }

        const dailyPostCount = db.prepare(`
          SELECT COUNT(1) AS count
          FROM posts
          WHERE user_id = ?
            AND created_at >= datetime('now', 'start of day')
        `).get(req.user.id).count;
        if (dailyPostCount >= config.maxPostsPerDay) {
          throw forbidden("daily posting cap reached");
        }

        const postResult = db.prepare(`
          INSERT INTO posts (user_id, caption, image_hash, image_data, mime_type, metadata_stripped)
          VALUES (?, ?, ?, ?, ?, 1)
        `).run(req.user.id, normalizedCaption, imageHash, stripped, outputMimeType);
        db.prepare("INSERT INTO image_hashes (image_hash, post_id) VALUES (?, ?)").run(imageHash, postResult.lastInsertRowid);
        issueUtc(
          req.user.id,
          config.postRewardUtc,
          "post_reward",
          "post",
          postResult.lastInsertRowid,
          `post:${postResult.lastInsertRowid}:${normalizedKey}`
        );
        return postResult.lastInsertRowid;
      }).immediate();

      res.status(201).json({
        id: postId,
        caption: normalizedCaption,
        imageHash,
        mimeType: outputMimeType,
        metadataStripped: true
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/posts/:id", authRequired, (req, res, next) => {
    try {
      const postId = safeParseInt(req.params.id, "post id");
      const post = db.prepare(`
        SELECT id, caption, image_hash AS imageHash, mime_type AS mimeType, metadata_stripped AS metadataStripped, created_at AS createdAt
        FROM posts WHERE id = ?
      `).get(postId);
      if (!post) {
        throw notFound("Post not found.");
      }
      res.json({ ...post, imageUrl: `/posts/${post.id}/image` });
    } catch (error) {
      next(error);
    }
  });

  app.get("/posts/:id/image", authRequired, (req, res, next) => {
    try {
      const postId = safeParseInt(req.params.id, "post id");
      const row = db.prepare("SELECT image_data, mime_type FROM posts WHERE id = ?").get(postId);
      if (!row) {
        throw notFound("Post not found.");
      }
      res.set("Content-Type", row.mime_type);
      res.send(row.image_data);
    } catch (error) {
      next(error);
    }
  });

  app.get("/me/balance", authRequired, (req, res) => {
    const row = db.prepare("SELECT COALESCE(SUM(amount), 0) AS balance FROM token_ledger WHERE user_id = ?").get(req.user.id);
    res.json({ userId: req.user.id, balance: row.balance });
  });

  app.get("/me/ledger", authRequired, (req, res) => {
    const rawPage = Number(req.query.page ?? 1);
    const rawPageSize = Number(req.query.pageSize ?? 20);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const pageSize = Number.isInteger(rawPageSize) && rawPageSize >= 1 ? Math.min(100, rawPageSize) : 20;
    const offset = (page - 1) * pageSize;
    const entries = db.prepare(`
      SELECT id, amount, reason, source_type AS sourceType, source_id AS sourceId, idempotency_key AS idempotencyKey, created_at AS createdAt
      FROM token_ledger
      WHERE user_id = ?
      ORDER BY id DESC
      LIMIT ? OFFSET ?
    `).all(req.user.id, pageSize, offset);
    res.json({ page, pageSize, entries });
  });

  app.get("/partner/tracks/:id", partnerRequired("tracks:read"), (req, res, next) => {
    try {
      const id = safeParseInt(req.params.id, "track id");
      const track = db.prepare("SELECT id, title, artist_name AS artistName, created_at AS createdAt FROM tracks WHERE id = ?").get(id);
      if (!track) {
        auditPartner(req.partner.partner_id, req.partner.id, req.path, req.partnerScope, "denied", "track not found");
        throw notFound("Track not found.");
      }
      auditPartner(req.partner.partner_id, req.partner.id, req.path, req.partnerScope, "allowed", "track read");
      res.json(track);
    } catch (error) {
      next(error);
    }
  });

  app.get("/partner/posts/:id", partnerRequired("posts:read"), (req, res, next) => {
    try {
      const id = safeParseInt(req.params.id, "post id");
      const post = db.prepare(
        "SELECT id, caption, image_hash AS imageHash, mime_type AS mimeType, created_at AS createdAt FROM posts WHERE id = ?"
      ).get(id);
      if (!post) {
        auditPartner(req.partner.partner_id, req.partner.id, req.path, req.partnerScope, "denied", "post not found");
        throw notFound("Post not found.");
      }
      auditPartner(req.partner.partner_id, req.partner.id, req.path, req.partnerScope, "allowed", "post read");
      res.json(post);
    } catch (error) {
      next(error);
    }
  });

  app.post("/partner/aicp/validate", partnerRequired("aicp:validate"), (req, res, next) => {
    try {
      const message = req.body?.message;
      if (!message || typeof message !== "object") {
        throw badRequest("message object is required");
      }
      const validation = validateAICPMessage(message);
      auditPartner(req.partner.partner_id, req.partner.id, req.path, req.partnerScope, "allowed", validation.valid ? "message valid" : "message invalid");
      res.json(validation);
    } catch (error) {
      next(error);
    }
  });

  app.post("/admin/partners", authRequired, requireRole("admin"), (req, res, next) => {
    try {
      const { name, kind, description, status } = req.body || {};
      errorIf(!name || typeof name !== "string" || !name.trim(), "name is required");
      if (!["ai", "api"].includes(kind)) {
        throw badRequest("kind must be ai or api");
      }
      const partnerStatus = status || "pending";
      if (!["pending", "active", "suspended"].includes(partnerStatus)) {
        throw badRequest("status must be pending, active, or suspended");
      }
      const result = db.prepare(
        "INSERT INTO partners (name, kind, description, status) VALUES (?, ?, ?, ?)"
      ).run(name.trim(), kind, description || null, partnerStatus);
      const partnerId = result.lastInsertRowid;
      for (const scope of DEFAULT_PARTNER_SCOPES) {
        db.prepare("INSERT INTO partner_scopes (partner_id, scope) VALUES (?, ?)").run(partnerId, scope);
      }
      res.status(201).json({
        id: partnerId,
        name: name.trim(),
        kind,
        status: partnerStatus,
        scopes: DEFAULT_PARTNER_SCOPES
      });
    } catch (error) {
      if (String(error.message).includes("UNIQUE")) {
        return next(badRequest("partner name already exists"));
      }
      return next(error);
    }
    return null;
  });

  app.post("/admin/partners/:id/keys", authRequired, requireRole("admin"), (req, res, next) => {
    try {
      const partnerId = safeParseInt(req.params.id, "partner id");
      const { expiresInDays = 90 } = req.body || {};
      const parsedDays = Number(expiresInDays);
      if (!Number.isFinite(parsedDays) || parsedDays <= 0 || parsedDays > 3650) {
        throw badRequest("expiresInDays must be a number between 1 and 3650.");
      }
      const partner = db.prepare("SELECT id FROM partners WHERE id = ?").get(partnerId);
      if (!partner) {
        throw notFound("Partner not found.");
      }
      const apiKey = generateOpaqueKey();
      const hash = hashApiKey(apiKey);
      const prefix = apiKey.slice(0, 12);
      const expiresAt = new Date(Date.now() + parsedDays * 24 * 60 * 60 * 1000).toISOString();
      const result = db.prepare(
        "INSERT INTO partner_keys (partner_id, key_hash, key_prefix, expires_at) VALUES (?, ?, ?, ?)"
      ).run(partnerId, hash, prefix, expiresAt);
      res.status(201).json({
        keyId: result.lastInsertRowid,
        partnerId,
        apiKey,
        keyPrefix: prefix,
        expiresAt
      });
    } catch (error) {
      next(error);
    }
  });

  app.delete("/admin/partners/:id/keys/:keyId", authRequired, requireRole("admin"), (req, res, next) => {
    try {
      const partnerId = safeParseInt(req.params.id, "partner id");
      const keyId = safeParseInt(req.params.keyId, "key id");
      const updated = db.prepare(`
        UPDATE partner_keys
        SET revoked_at = datetime('now')
        WHERE id = ? AND partner_id = ?
      `).run(keyId, partnerId);
      if (updated.changes === 0) {
        throw notFound("Partner key not found.");
      }
      res.json({ revoked: true });
    } catch (error) {
      next(error);
    }
  });

  app.patch("/admin/partners/:id/scopes", authRequired, requireRole("admin"), (req, res, next) => {
    try {
      const partnerId = safeParseInt(req.params.id, "partner id");
      const { scopes } = req.body || {};
      if (!Array.isArray(scopes) || scopes.length === 0) {
        throw badRequest("scopes must be a non-empty array");
      }

      for (const scope of scopes) {
        if (FORBIDDEN_PARTNER_SCOPES.has(scope)) {
          throw forbidden(`Scope ${scope} is forbidden.`);
        }
        if (!ALLOWED_PARTNER_SCOPES.has(scope)) {
          throw badRequest(`Unsupported scope: ${scope}`);
        }
      }

      const exists = db.prepare("SELECT id FROM partners WHERE id = ?").get(partnerId);
      if (!exists) {
        throw notFound("Partner not found.");
      }
      const uniqueScopes = [...new Set(scopes)];
      const tx = db.transaction(() => {
        db.prepare("DELETE FROM partner_scopes WHERE partner_id = ?").run(partnerId);
        for (const scope of uniqueScopes) {
          db.prepare("INSERT INTO partner_scopes (partner_id, scope) VALUES (?, ?)").run(partnerId, scope);
        }
      });
      tx();
      res.json({ partnerId, scopes: uniqueScopes });
    } catch (error) {
      next(error);
    }
  });

  app.get("/admin/partners/:id/audit", authRequired, requireRole("admin"), (req, res, next) => {
    try {
      const partnerId = safeParseInt(req.params.id, "partner id");
      const logs = db.prepare(`
        SELECT id, route, scope, outcome, detail, created_at AS createdAt
        FROM partner_audit_logs
        WHERE partner_id = ?
        ORDER BY id DESC
      `).all(partnerId);
      res.json({ partnerId, logs });
    } catch (error) {
      next(error);
    }
  });

  app.use((req, _res, next) => {
    next(notFound("Route not found."));
  });

  app.use((error, _req, res, _next) => {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({
        code: error.code,
        message: error.message,
        statusCode: error.statusCode,
        details: error.details || undefined
      });
    }
    if (error && error.type === "entity.parse.failed") {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Malformed JSON request body.",
        statusCode: 400
      });
    }
    if (error && error.type === "entity.too.large") {
      return res.status(413).json({
        code: "PAYLOAD_TOO_LARGE",
        message: "Request payload exceeds maximum size.",
        statusCode: 413
      });
    }
    return res.status(500).json({
      code: "INTERNAL_ERROR",
      message: "Unexpected server error.",
      statusCode: 500
    });
  });

  app.locals.db = db;
  app.locals.config = config;
  app.locals.mesh = meshRouter.mesh;
  app.locals.cloudflareAccess = meshRouter.cloudflareAccess;
  return app;
}

module.exports = { createApp };
