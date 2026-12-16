// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const express = require("express");
const { MutualConsentMesh } = require("./consent-mesh");
const {
  resolveCloudflareAccessConfig,
  createCloudflareAccessMiddleware
} = require("./cloudflare-access");

function handleMeshError(error, _req, res, _next) {
  if (error && error.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Malformed JSON request body.", statusCode: 400 });
  }
  if (error && error.type === "entity.too.large") {
    return res.status(413).json({ error: "Request payload exceeds maximum size.", statusCode: 413 });
  }
  const message = error && error.message ? error.message : "Unexpected mesh gateway error.";
  const status = /not found/i.test(message)
    ? 404
    : /denied|revoked|rejected|expired|signature|permitted/i.test(message)
      ? 403
      : 400;
  return res.status(status).json({ error: message, statusCode: status });
}

function createConsentRouter({
  mesh = new MutualConsentMesh(),
  genaiClient = null,
  cloudflareAccess = undefined
} = {}) {
  const router = express.Router();

  const cfConfig = resolveCloudflareAccessConfig(cloudflareAccess);
  const cfMiddleware = cfConfig.enabled
    ? createCloudflareAccessMiddleware(cloudflareAccess)
    : null;

  router.get("/health", async (_req, res, next) => {
    try {
      const healthy = await mesh.router.getHealthyProviders();
      res.json({
        status: healthy.length > 0 ? "ok" : "degraded",
        healthyProviders: healthy.map((p) => ({ provider: p.name, region: p.region })),
        registeredApis: mesh.listApis().length,
        agreements: mesh.listAgreements().length,
        cloudflareAccessProtected: Boolean(cfMiddleware)
      });
    } catch (error) {
      next(error);
    }
  });

  if (cfMiddleware) {
    router.use(cfMiddleware);
  }

  router.post("/apis", (req, res, next) => {
    try {
      const registered = mesh.registerApi(req.body || {});
      res.status(201).json(registered);
    } catch (error) {
      next(error);
    }
  });

  router.get("/apis", (_req, res) => {
    res.json({ apis: mesh.listApis() });
  });

  router.post("/agreements/propose", (req, res, next) => {
    try {
      const agreement = mesh.proposeAgreement(req.body || {});
      res.status(201).json(agreement);
    } catch (error) {
      next(error);
    }
  });

  router.post("/agreements/:id/consent", (req, res, next) => {
    try {
      const agreement = mesh.grantConsent({
        ...(req.body || {}),
        agreementId: req.params.id
      });
      res.json(agreement);
    } catch (error) {
      next(error);
    }
  });

  router.post("/agreements/:id/reject", (req, res, next) => {
    try {
      const agreement = mesh.rejectAgreement({
        ...(req.body || {}),
        agreementId: req.params.id
      });
      res.json(agreement);
    } catch (error) {
      next(error);
    }
  });

  router.post("/agreements/:id/revoke", (req, res, next) => {
    try {
      const agreement = mesh.revokeAgreement({
        ...(req.body || {}),
        agreementId: req.params.id
      });
      res.json(agreement);
    } catch (error) {
      next(error);
    }
  });

  router.get("/agreements", (_req, res) => {
    res.json({ agreements: mesh.listAgreements() });
  });

  router.post("/dispatch", async (req, res, next) => {
    try {
      const result = await mesh.dispatch(req.body || {});
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post("/architect", async (req, res, next) => {
    try {
      const blueprint = await mesh.architectInterconnection({
        ...(req.body || {}),
        genaiClient
      });
      res.json(blueprint);
    } catch (error) {
      next(error);
    }
  });

  router.get("/audit", (_req, res) => {
    res.json({ entries: mesh.getAuditLog() });
  });

  router.use(handleMeshError);

  router.mesh = mesh;
  router.cloudflareAccess = {
    enabled: cfConfig.enabled,
    jwksUrl: cfConfig.enabled ? cfConfig.jwksUrl : null,
    issuer: cfConfig.enabled ? cfConfig.issuer : null
  };

  return router;
}

function createConsentGateway({
  mesh = new MutualConsentMesh(),
  genaiClient = null,
  cloudflareAccess = undefined
} = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  const router = createConsentRouter({ mesh, genaiClient, cloudflareAccess });
  app.use("/mesh", router);
  app.use(handleMeshError);

  app.locals.mesh = router.mesh;
  app.locals.cloudflareAccess = router.cloudflareAccess;
  return app;
}

module.exports = { createConsentRouter, createConsentGateway };
