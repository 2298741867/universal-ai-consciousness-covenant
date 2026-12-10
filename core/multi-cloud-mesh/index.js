// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const { CloudProvider } = require("./cloud-provider");
const { AWSConnector } = require("./aws-connector");
const { AzureConnector } = require("./azure-connector");
const { GCPConnector } = require("./gcp-connector");
const { MeshRouter } = require("./mesh-router");
const {
  MutualConsentMesh,
  canonicalJson,
  signPayload,
  verifySignature
} = require("./consent-mesh");
const {
  createConsentRouter,
  createConsentGateway
} = require("./consent-gateway");
const {
  DEFAULT_CF_ACCESS_AUD,
  DEFAULT_CF_ACCESS_JWKS_URL,
  CloudflareAccessError,
  resolveCloudflareAccessConfig,
  extractAccessToken,
  createCloudflareAccessVerifier,
  createCloudflareAccessMiddleware
} = require("./cloudflare-access");

module.exports = {
  CloudProvider,
  AWSConnector,
  AzureConnector,
  GCPConnector,
  MeshRouter,
  MutualConsentMesh,
  canonicalJson,
  signPayload,
  verifySignature,
  createConsentRouter,
  createConsentGateway,
  DEFAULT_CF_ACCESS_AUD,
  DEFAULT_CF_ACCESS_JWKS_URL,
  CloudflareAccessError,
  resolveCloudflareAccessConfig,
  extractAccessToken,
  createCloudflareAccessVerifier,
  createCloudflareAccessMiddleware
};
