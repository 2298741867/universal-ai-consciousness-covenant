// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const path = require("path");

function getConfig() {
  const dataDir = process.env.BRINGIN_HOME_DATA_DIR
    ? path.resolve(process.env.BRINGIN_HOME_DATA_DIR)
    : path.resolve(process.cwd(), "app", "bringin-it-home", "data");

  if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET must be set when NODE_ENV=production");
  }

  return {
    env: process.env.NODE_ENV || "development",
    port: Number(process.env.PORT || 3000),
    jwtSecret: process.env.JWT_SECRET || "dev-only-jwt-secret-change-me",
    stripeSecretKey: process.env.STRIPE_SECRET_KEY,
    stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
    rewardsPublicUrl: process.env.REWARDS_PUBLIC_URL || "http://localhost:3000",
    dbPath: process.env.BRINGIN_HOME_DB_PATH || path.join(dataDir, "bringin-it-home.db"),
    listenerRewardUtc: Number(process.env.LISTENER_REWARD_UTC || 10),
    artistRewardUtc: Number(process.env.ARTIST_REWARD_UTC || 3),
    postRewardUtc: Number(process.env.POST_REWARD_UTC || 5),
    maxPostsPerDay: Number(process.env.MAX_POSTS_PER_DAY || 5),
    maxImageBytes: Number(process.env.MAX_IMAGE_BYTES || 5 * 1024 * 1024),
    geminiApiKey: process.env.GEMINI_API_KEY || "",
    cfAccessAud: process.env.CF_ACCESS_AUD || "",
    cfAccessJwksUrl: process.env.CF_ACCESS_JWKS_URL || ""
  };
}

module.exports = { getConfig };
