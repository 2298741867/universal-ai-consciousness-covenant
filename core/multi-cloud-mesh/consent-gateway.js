// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const express = require("express");
const { MutualConsentMesh } = require("./consent-mesh");

function createConsentGateway({ mesh = new MutualConsentMesh(), genaiClient = null } = {}) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/mesh/health", async (_req, res, next) => {
    try {
      const healthy = await mesh.router.getHealthyProviders();
      res.json({
        status: healthy.length > 0 ? "ok" : "degraded",
        healthyProviders: healthy.map((p) => ({ provider: p.name, region: p.region })),
        registeredApis: mesh.listApis().length,
        agreements: mesh.listAgreements().length
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/mesh/apis", (req, res, next) => {
    try {
      const registered = mesh.registerApi(req.body || {});
      res.status(201).json(registered);
    } catch (error) {
      next(error);
    }
  });

  app.get("/mesh/apis", (_req, res) => {
    res.json({ apis: mesh.listApis() });
  });

  app.post("/mesh/agreements/propose", (req, res, next) => {
    try {
      const agreement = mesh.proposeAgreement(req.body || {});
      res.status(201).json(agreement);
    } catch (error) {
      next(error);
    }
  });

  app.post("/mesh/agreements/:id/consent", (req, res, next) => {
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

  app.post("/mesh/agreements/:id/reject", (req, res, next) => {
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

  app.post("/mesh/agreements/:id/revoke", (req, res, next) => {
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

  app.get("/mesh/agreements", (_req, res) => {
    res.json({ agreements: mesh.listAgreements() });
  });

  app.post("/mesh/dispatch", async (req, res, next) => {
    try {
      const result = await mesh.dispatch(req.body || {});
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.post("/mesh/architect", async (req, res, next) => {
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

  app.get("/mesh/audit", (_req, res) => {
    res.json({ entries: mesh.getAuditLog() });
  });

  app.use((error, _req, res, _next) => {
    const message = error && error.message ? error.message : "Unexpected mesh gateway error.";
    const status = /not found/i.test(message)
      ? 404
      : /denied|revoked|rejected|expired|signature|permitted/i.test(message)
        ? 403
        : 400;
    res.status(status).json({ error: message, statusCode: status });
  });

  app.locals.mesh = mesh;
  return app;
}

module.exports = { createConsentGateway };
