// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const crypto = require("crypto");

function base64UrlEncode(value) {
  return Buffer.from(value).toString("base64url");
}

function base64UrlDecode(value) {
  return Buffer.from(value, "base64url").toString("utf8");
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const iterations = 120000;
  const keyLength = 64;
  const digest = "sha512";
  const hash = crypto.pbkdf2Sync(password, salt, iterations, keyLength, digest).toString("hex");
  return `pbkdf2$${digest}$${iterations}$${salt}$${hash}`;
}

function verifyPassword(password, encoded) {
  if (typeof password !== "string") {
    return false;
  }
  const parts = String(encoded || "").split("$");
  if (parts.length !== 5 || parts[0] !== "pbkdf2") {
    return false;
  }
  const [, digest, iterationsRaw, salt, originalHash] = parts;
  const iterations = Number(iterationsRaw);
  if (
    !Number.isInteger(iterations) ||
    iterations <= 0 ||
    !salt ||
    !originalHash ||
    originalHash.length % 2 !== 0 ||
    !/^[0-9a-f]+$/i.test(originalHash)
  ) {
    return false;
  }
  const expectedBuf = Buffer.from(originalHash, "hex");
  if (expectedBuf.length === 0) {
    return false;
  }
  try {
    const derivedBuf = crypto.pbkdf2Sync(password, salt, iterations, expectedBuf.length, digest);
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch (_error) {
    return false;
  }
}

function signJwt(payload, secret, expiresInSeconds = 60 * 60 * 24) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const completePayload = { ...payload, iat: now, exp: now + expiresInSeconds };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(completePayload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto.createHmac("sha256", secret).update(signingInput).digest("base64url");
  return `${signingInput}.${signature}`;
}

function verifyJwt(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [header, payload, signature] = parts;
  let parsedHeader;
  try {
    parsedHeader = JSON.parse(base64UrlDecode(header));
  } catch (_error) {
    return null;
  }
  if (!parsedHeader || parsedHeader.alg !== "HS256" || parsedHeader.typ !== "JWT") {
    return null;
  }
  const signingInput = `${header}.${payload}`;
  const expected = crypto.createHmac("sha256", secret).update(signingInput).digest("base64url");
  if (Buffer.byteLength(signature) !== Buffer.byteLength(expected) ||
    !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(base64UrlDecode(payload));
  } catch (_error) {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || typeof parsed.exp !== "number" || parsed.exp < Math.floor(Date.now() / 1000)) {
    return null;
  }
  return parsed;
}

function generateOpaqueKey() {
  return `pk_live_${crypto.randomBytes(24).toString("hex")}`;
}

function hashApiKey(key) {
  return hashPassword(key);
}

function verifyApiKey(key, keyHash) {
  return verifyPassword(key, keyHash);
}

module.exports = {
  hashPassword,
  verifyPassword,
  signJwt,
  verifyJwt,
  generateOpaqueKey,
  hashApiKey,
  verifyApiKey
};
