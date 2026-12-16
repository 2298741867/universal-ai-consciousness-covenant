// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const crypto = require("crypto");
const { expect } = require("chai");
const request = require("supertest");
const { MutualConsentMesh, signPayload } = require("../core/multi-cloud-mesh/consent-mesh");
const { createConsentGateway } = require("../core/multi-cloud-mesh/consent-gateway");
const {
  DEFAULT_CF_ACCESS_AUD,
  DEFAULT_CF_ACCESS_JWKS_URL
} = require("../core/multi-cloud-mesh/cloudflare-access");
const { MeshRouter } = require("../core/multi-cloud-mesh/mesh-router");
const { AWSConnector } = require("../core/multi-cloud-mesh/aws-connector");
const { AzureConnector } = require("../core/multi-cloud-mesh/azure-connector");
const { GCPConnector } = require("../core/multi-cloud-mesh/gcp-connector");

describe("Multi-Cloud Mutual-Consent API Infrastructure", function () {
  function setupTwoCloudApis() {
    const router = new MeshRouter();
    const aws = new AWSConnector({ weight: 1 });
    const azure = new AzureConnector({ weight: 1 });
    const gcp = new GCPConnector({ weight: 1 });
    router.registerProvider(aws);
    router.registerProvider(azure);
    router.registerProvider(gcp);

    const mesh = new MutualConsentMesh({ router });
    const received = [];

    mesh.registerApi({
      apiId: "aws-training-api",
      provider: "aws",
      region: "us-east-1",
      endpoint: "https://training.aws.example/api",
      capabilities: ["fl:aggregate", "aicp:validate", "metrics:read"],
      allowedIntents: ["submit_gradient_update", "query_blockchain_state"],
      secret: "aws-secret-key"
    });

    mesh.registerApi({
      apiId: "gcp-covenant-api",
      provider: "gcp",
      region: "us-central1",
      endpoint: "https://covenant.gcp.example/api",
      capabilities: ["fl:aggregate", "aicp:validate"],
      allowedIntents: ["submit_gradient_update", "query_blockchain_state"],
      secret: "gcp-secret-key",
      handler: async (envelope) => {
        received.push(envelope);
        return { accepted: true, echo: envelope.payload };
      }
    });

    return { mesh, aws, azure, gcp, received };
  }

  it("blocks communication until BOTH APIs explicitly agree", async function () {
    const { mesh } = setupTwoCloudApis();
    const proposal = mesh.proposeAgreement({
      fromApiId: "aws-training-api",
      toApiId: "gcp-covenant-api",
      scopes: ["fl:aggregate", "aicp:validate"],
      intents: ["submit_gradient_update"]
    });
    expect(proposal.status).to.equal("pending");

    // Unilateral proposal must be denied
    let deniedError;
    try {
      await mesh.dispatch({
        agreementId: proposal.agreementId,
        fromApiId: "aws-training-api",
        toApiId: "gcp-covenant-api",
        scope: "fl:aggregate",
        intent: "submit_gradient_update",
        payload: { round: 1 }
      });
    } catch (error) {
      deniedError = error;
    }
    expect(deniedError.message).to.include("both APIs must agree");

    // Only one party consents -> still pending and denied
    const partial = mesh.grantConsent({
      agreementId: proposal.agreementId,
      apiId: "aws-training-api",
      approvedScopes: ["fl:aggregate", "aicp:validate"],
      approvedIntents: ["submit_gradient_update"]
    });
    expect(partial.status).to.equal("pending");
    expect(partial.consentedApis).to.deep.equal(["aws-training-api"]);

    // Second party consents with a narrower scope -> active with intersected scope
    const active = mesh.grantConsent({
      agreementId: proposal.agreementId,
      apiId: "gcp-covenant-api",
      approvedScopes: ["fl:aggregate"],
      approvedIntents: ["submit_gradient_update"]
    });
    expect(active.status).to.equal("active");
    expect(active.agreedScopes).to.deep.equal(["fl:aggregate"]);
    expect(active.agreementHash).to.be.a("string").with.lengthOf(64);

    // Agreed scope succeeds across clouds
    const receipt = await mesh.dispatch({
      agreementId: proposal.agreementId,
      fromApiId: "aws-training-api",
      toApiId: "gcp-covenant-api",
      scope: "fl:aggregate",
      intent: "submit_gradient_update",
      payload: { round: 1, loss: 0.12 }
    });
    expect(receipt.delivered).to.equal(true);
    expect(receipt.response.accepted).to.equal(true);
    expect(receipt.routedVia.provider).to.be.oneOf(["aws", "azure", "gcp"]);

    // Non-intersected scope is still rejected
    let scopeError;
    try {
      await mesh.dispatch({
        agreementId: proposal.agreementId,
        fromApiId: "aws-training-api",
        toApiId: "gcp-covenant-api",
        scope: "aicp:validate",
        intent: "submit_gradient_update",
        payload: { round: 2 }
      });
    } catch (error) {
      scopeError = error;
    }
    expect(scopeError.message).to.include("not permitted");
  });

  it("marks agreement incompatible when consented scopes do not overlap", function () {
    const { mesh } = setupTwoCloudApis();
    const proposal = mesh.proposeAgreement({
      fromApiId: "aws-training-api",
      toApiId: "gcp-covenant-api",
      scopes: ["fl:aggregate", "metrics:read"],
      intents: ["submit_gradient_update"]
    });
    mesh.grantConsent({
      agreementId: proposal.agreementId,
      apiId: "aws-training-api",
      approvedScopes: ["metrics:read"],
      approvedIntents: ["submit_gradient_update"]
    });
    const finalState = mesh.grantConsent({
      agreementId: proposal.agreementId,
      apiId: "gcp-covenant-api",
      approvedScopes: ["fl:aggregate"],
      approvedIntents: ["submit_gradient_update"]
    });
    expect(finalState.status).to.equal("incompatible");
  });

  it("halts communication immediately when either API revokes consent and rejects tampered signatures", async function () {
    const { mesh } = setupTwoCloudApis();
    const proposal = mesh.proposeAgreement({
      fromApiId: "aws-training-api",
      toApiId: "gcp-covenant-api",
      scopes: ["fl:aggregate"],
      intents: ["submit_gradient_update"]
    });
    mesh.grantConsent({ agreementId: proposal.agreementId, apiId: "aws-training-api" });
    mesh.grantConsent({ agreementId: proposal.agreementId, apiId: "gcp-covenant-api" });

    // Tampered signature rejected
    let sigError;
    try {
      await mesh.dispatch({
        agreementId: proposal.agreementId,
        fromApiId: "aws-training-api",
        toApiId: "gcp-covenant-api",
        scope: "fl:aggregate",
        intent: "submit_gradient_update",
        payload: { round: 1 },
        signature: "0000deadbeef"
      });
    } catch (error) {
      sigError = error;
    }
    expect(sigError.message).to.include("signature");

    // Unilateral revocation immediately stops communication
    const revoked = mesh.revokeAgreement({
      agreementId: proposal.agreementId,
      apiId: "gcp-covenant-api",
      reason: "maintenance window"
    });
    expect(revoked.status).to.equal("revoked");

    let revokedError;
    try {
      await mesh.dispatch({
        agreementId: proposal.agreementId,
        fromApiId: "aws-training-api",
        toApiId: "gcp-covenant-api",
        scope: "fl:aggregate",
        intent: "submit_gradient_update",
        payload: { round: 2 }
      });
    } catch (error) {
      revokedError = error;
    }
    expect(revokedError.message).to.include("revoked");
  });

  it("fails over across healthy clouds when one cloud provider is down", async function () {
    const { mesh, aws, azure } = setupTwoCloudApis();
    aws.setAvailability(false);
    azure.setAvailability(false);

    const proposal = mesh.proposeAgreement({
      fromApiId: "aws-training-api",
      toApiId: "gcp-covenant-api",
      scopes: ["fl:aggregate"],
      intents: ["submit_gradient_update"]
    });
    mesh.grantConsent({ agreementId: proposal.agreementId, apiId: "aws-training-api" });
    mesh.grantConsent({ agreementId: proposal.agreementId, apiId: "gcp-covenant-api" });

    const receipt = await mesh.dispatch({
      agreementId: proposal.agreementId,
      fromApiId: "aws-training-api",
      toApiId: "gcp-covenant-api",
      scope: "fl:aggregate",
      intent: "submit_gradient_update",
      payload: { failover: true }
    });
    expect(receipt.delivered).to.equal(true);
    expect(receipt.routedVia.provider).to.equal("gcp");
  });

  it("architects multi-cloud interconnections via HTTP gateway and optional Gemini Interactions advisor", async function () {
    const mockGenAI = {
      interactions: {
        create: async ({ model, input }) => ({
          id: "int_test_1",
          model,
          output_text: `Recommended mutual-consent mesh for: ${input.split("\n")[1]}`
        })
      }
    };
    const app = createConsentGateway({ genaiClient: mockGenAI });
    const api = request(app);

    await api.post("/mesh/apis").send({
      apiId: "azure-analytics-api",
      provider: "azure",
      region: "eastus",
      endpoint: "https://analytics.azure.example",
      capabilities: ["aicp:validate", "fl:aggregate"],
      allowedIntents: ["query_blockchain_state"],
      secret: "azure-key"
    }).expect(201);

    await api.post("/mesh/apis").send({
      apiId: "gcp-ledger-api",
      provider: "gcp",
      region: "us-central1",
      endpoint: "https://ledger.gcp.example",
      capabilities: ["aicp:validate"],
      allowedIntents: ["query_blockchain_state"],
      secret: "gcp-key"
    }).expect(201);

    const blueprint = await api.post("/mesh/architect").send({
      fromApiId: "azure-analytics-api",
      toApiId: "gcp-ledger-api",
      goal: "Cross-cloud ledger state queries with bilateral consent"
    }).expect(200);
    expect(blueprint.body.crossCloud).to.equal(true);
    expect(blueprint.body.recommendedScopes).to.deep.equal(["aicp:validate"]);
    expect(blueprint.body.aiRecommendation).to.include("azure-analytics-api");

    const proposal = await api.post("/mesh/agreements/propose").send({
      fromApiId: "azure-analytics-api",
      toApiId: "gcp-ledger-api",
      scopes: ["aicp:validate"],
      intents: ["query_blockchain_state"]
    }).expect(201);

    // Denied before bilateral consent
    await api.post("/mesh/dispatch").send({
      agreementId: proposal.body.agreementId,
      fromApiId: "azure-analytics-api",
      toApiId: "gcp-ledger-api",
      scope: "aicp:validate",
      intent: "query_blockchain_state",
      payload: { query: "round" }
    }).expect(403);

    const sigA = signPayload("azure-key", {
      agreementId: proposal.body.agreementId,
      apiId: "azure-analytics-api",
      approvedScopes: ["aicp:validate"],
      approvedIntents: ["query_blockchain_state"]
    });
    await api.post(`/mesh/agreements/${proposal.body.agreementId}/consent`).send({
      apiId: "azure-analytics-api",
      approvedScopes: ["aicp:validate"],
      approvedIntents: ["query_blockchain_state"],
      signature: sigA
    }).expect(200);

    await api.post(`/mesh/agreements/${proposal.body.agreementId}/consent`).send({
      apiId: "gcp-ledger-api",
      approvedScopes: ["aicp:validate"],
      approvedIntents: ["query_blockchain_state"]
    }).expect(200);

    const dispatched = await api.post("/mesh/dispatch").send({
      agreementId: proposal.body.agreementId,
      fromApiId: "azure-analytics-api",
      toApiId: "gcp-ledger-api",
      scope: "aicp:validate",
      intent: "query_blockchain_state",
      payload: { query: "round" }
    }).expect(200);
    expect(dispatched.body.delivered).to.equal(true);

    const audit = await api.get("/mesh/audit").expect(200);
    expect(audit.body.entries.some((e) => e.action === "agreement_activated")).to.equal(true);
    expect(audit.body.entries.some((e) => e.action === "dispatch_delivered")).to.equal(true);
  });

  describe("Cloudflare Access JWT verification on consent gateway", function () {
    function createRsaKeyMaterial(kid) {
      const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
      const jwk = {
        ...publicKey.export({ format: "jwk" }),
        kid,
        use: "sig",
        alg: "RS256"
      };
      return { kid, jwk, publicKey, privateKey };
    }

    function signRs256Jwt(privateKey, header, payload) {
      const encodedHeader = Buffer.from(JSON.stringify(header)).toString("base64url");
      const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
      const signingInput = `${encodedHeader}.${encodedPayload}`;
      const signature = crypto
        .sign("sha256", Buffer.from(signingInput, "ascii"), privateKey)
        .toString("base64url");
      return `${signingInput}.${signature}`;
    }

    function buildValidClaims(overrides = {}) {
      const now = Math.floor(Date.now() / 1000);
      return {
        aud: [DEFAULT_CF_ACCESS_AUD],
        iss: "https://fragrant-wave-1988.cloudflareaccess.com",
        sub: "user-covenant-1",
        email: "operator@covenant.example",
        iat: now - 10,
        nbf: now - 10,
        exp: now + 300,
        ...overrides
      };
    }

    it("keeps /mesh/health public while enforcing Cloudflare Access JWT on protected routes via header or cookie", async function () {
      const key1 = createRsaKeyMaterial("cf-kid-1");
      let fetchCount = 0;
      const requestedUrls = [];
      const mockFetch = async (url) => {
        fetchCount += 1;
        requestedUrls.push(url);
        return {
          ok: true,
          status: 200,
          json: async () => ({ keys: [key1.jwk] })
        };
      };

      const app = createConsentGateway({
        cloudflareAccess: {
          aud: DEFAULT_CF_ACCESS_AUD,
          jwksUrl: DEFAULT_CF_ACCESS_JWKS_URL,
          fetchImpl: mockFetch
        }
      });
      const api = request(app);

      // Health endpoint stays accessible without Cloudflare Access headers
      const health = await api.get("/mesh/health").expect(200);
      expect(health.body.status).to.equal("ok");
      expect(health.body.cloudflareAccessProtected).to.equal(true);

      // Protected routes reject missing assertions
      await api.get("/mesh/apis").expect(401);

      const validJwt = signRs256Jwt(
        key1.privateKey,
        { alg: "RS256", typ: "JWT", kid: key1.kid },
        buildValidClaims()
      );

      // Valid Cf-Access-Jwt-Assertion header grants access
      await api
        .post("/mesh/apis")
        .set("Cf-Access-Jwt-Assertion", validJwt)
        .send({
          apiId: "cf-protected-api",
          provider: "gcp",
          region: "us-central1",
          endpoint: "https://protected.gcp.example",
          capabilities: ["aicp:validate"],
          allowedIntents: ["query_blockchain_state"],
          secret: "protected-secret"
        })
        .expect(201);

      // Valid CF_Authorization cookie fallback also grants access and reuses JWKS cache
      const list = await api
        .get("/mesh/apis")
        .set("Cookie", `other=1; CF_Authorization=${validJwt}`)
        .expect(200);

      expect(list.body.apis.some((item) => item.apiId === "cf-protected-api")).to.equal(true);
      expect(requestedUrls).to.deep.equal([DEFAULT_CF_ACCESS_JWKS_URL]);
      expect(fetchCount).to.equal(1);
    });

    it("rejects mismatched AUD, wrong issuer, expired, tampered, and algorithm-confusion JWTs", async function () {
      const key1 = createRsaKeyMaterial("cf-kid-1");
      const rogueKey = createRsaKeyMaterial("cf-kid-1");
      const mockFetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({ keys: [key1.jwk] })
      });

      const app = createConsentGateway({
        cloudflareAccess: {
          aud: DEFAULT_CF_ACCESS_AUD,
          jwksUrl: DEFAULT_CF_ACCESS_JWKS_URL,
          fetchImpl: mockFetch,
          clockToleranceSeconds: 0
        }
      });
      const api = request(app);

      // Wrong AUD
      const wrongAudJwt = signRs256Jwt(
        key1.privateKey,
        { alg: "RS256", typ: "JWT", kid: key1.kid },
        buildValidClaims({ aud: ["0000000000000000000000000000000000000000000000000000000000000000"] })
      );
      const wrongAudRes = await api
        .get("/mesh/apis")
        .set("Cf-Access-Jwt-Assertion", wrongAudJwt)
        .expect(401);
      expect(wrongAudRes.body.error).to.include("AUD");

      // Wrong issuer
      const wrongIssJwt = signRs256Jwt(
        key1.privateKey,
        { alg: "RS256", typ: "JWT", kid: key1.kid },
        buildValidClaims({ iss: "https://other-team.cloudflareaccess.com" })
      );
      const wrongIssRes = await api
        .get("/mesh/apis")
        .set("Cf-Access-Jwt-Assertion", wrongIssJwt)
        .expect(401);
      expect(wrongIssRes.body.error).to.include("issuer");

      // Expired token
      const expiredJwt = signRs256Jwt(
        key1.privateKey,
        { alg: "RS256", typ: "JWT", kid: key1.kid },
        buildValidClaims({ exp: Math.floor(Date.now() / 1000) - 60 })
      );
      const expiredRes = await api
        .get("/mesh/apis")
        .set("Cf-Access-Jwt-Assertion", expiredJwt)
        .expect(401);
      expect(expiredRes.body.error).to.include("expired");

      // Signed with wrong private key
      const wrongSigJwt = signRs256Jwt(
        rogueKey.privateKey,
        { alg: "RS256", typ: "JWT", kid: key1.kid },
        buildValidClaims()
      );
      const wrongSigRes = await api
        .get("/mesh/apis")
        .set("Cf-Access-Jwt-Assertion", wrongSigJwt)
        .expect(401);
      expect(wrongSigRes.body.error).to.include("signature");

      // Algorithm confusion (HS256 / none)
      const encodedNoneHeader = Buffer.from(JSON.stringify({ alg: "none", kid: key1.kid })).toString("base64url");
      const encodedPayload = Buffer.from(JSON.stringify(buildValidClaims())).toString("base64url");
      await api
        .get("/mesh/apis")
        .set("Cf-Access-Jwt-Assertion", `${encodedNoneHeader}.${encodedPayload}.fake`)
        .expect(401);

      const encodedHsHeader = Buffer.from(JSON.stringify({ alg: "HS256", kid: key1.kid })).toString("base64url");
      await api
        .get("/mesh/apis")
        .set("Cf-Access-Jwt-Assertion", `${encodedHsHeader}.${encodedPayload}.fake`)
        .expect(401);
    });

    it("activates automatically from CF_ACCESS_AUD env var and refreshes JWKS on key rotation", async function () {
      const prevAud = process.env.CF_ACCESS_AUD;
      const prevJwks = process.env.CF_ACCESS_JWKS_URL;
      const key1 = createRsaKeyMaterial("cf-kid-rot-1");
      const key2 = createRsaKeyMaterial("cf-kid-rot-2");
      let activeKeys = [key1.jwk];
      let fetchCount = 0;

      const mockFetch = async () => {
        fetchCount += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ keys: activeKeys })
        };
      };

      try {
        process.env.CF_ACCESS_AUD = DEFAULT_CF_ACCESS_AUD;
        process.env.CF_ACCESS_JWKS_URL = DEFAULT_CF_ACCESS_JWKS_URL;

        const app = createConsentGateway({
          cloudflareAccess: {
            fetchImpl: mockFetch,
            refreshCooldownMs: 0
          }
        });
        expect(app.locals.cloudflareAccess.enabled).to.equal(true);
        expect(app.locals.cloudflareAccess.jwksUrl).to.equal(DEFAULT_CF_ACCESS_JWKS_URL);

        const api = request(app);
        const jwt1 = signRs256Jwt(
          key1.privateKey,
          { alg: "RS256", typ: "JWT", kid: key1.kid },
          buildValidClaims()
        );
        await api.get("/mesh/apis").set("Cf-Access-Jwt-Assertion", jwt1).expect(200);
        expect(fetchCount).to.equal(1);

        // Rotate JWKS to key2 and send a JWT signed by key2
        activeKeys = [key2.jwk];
        const jwt2 = signRs256Jwt(
          key2.privateKey,
          { alg: "RS256", typ: "JWT", kid: key2.kid },
          buildValidClaims()
        );
        await api.get("/mesh/apis").set("Cf-Access-Jwt-Assertion", jwt2).expect(200);
        expect(fetchCount).to.equal(2);
      } finally {
        if (prevAud === undefined) {
          delete process.env.CF_ACCESS_AUD;
        } else {
          process.env.CF_ACCESS_AUD = prevAud;
        }
        if (prevJwks === undefined) {
          delete process.env.CF_ACCESS_JWKS_URL;
        } else {
          process.env.CF_ACCESS_JWKS_URL = prevJwks;
        }
      }
    });

    it("avoids duplicate JWKS fetches for an unknown kid right after a fresh fetch", async function () {
      const key1 = createRsaKeyMaterial("cf-kid-known");
      const unknownKey = createRsaKeyMaterial("cf-kid-unknown");
      let fetchCount = 0;
      const mockFetch = async () => {
        fetchCount += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ keys: [key1.jwk] })
        };
      };

      const app = createConsentGateway({
        cloudflareAccess: {
          aud: DEFAULT_CF_ACCESS_AUD,
          jwksUrl: DEFAULT_CF_ACCESS_JWKS_URL,
          fetchImpl: mockFetch,
          refreshCooldownMs: 0
        }
      });
      const api = request(app);

      const unknownJwt = signRs256Jwt(
        unknownKey.privateKey,
        { alg: "RS256", typ: "JWT", kid: unknownKey.kid },
        buildValidClaims()
      );
      await api.get("/mesh/apis").set("Cf-Access-Jwt-Assertion", unknownJwt).expect(401);
      expect(fetchCount).to.equal(1);
    });
  });

  it("prevents mutating active agreements, rejecting revoked agreements, and empty-string signature bypasses", async function () {
    const { mesh } = setupTwoCloudApis();
    const proposal = mesh.proposeAgreement({
      fromApiId: "aws-training-api",
      toApiId: "gcp-covenant-api",
      scopes: ["fl:aggregate", "aicp:validate"],
      intents: ["submit_gradient_update"]
    });

    // Explicitly passing empty signature must fail instead of auto-signing
    expect(() =>
      mesh.grantConsent({
        agreementId: proposal.agreementId,
        apiId: "aws-training-api",
        signature: ""
      })
    ).to.throw(/Invalid consent signature/);

    mesh.grantConsent({ agreementId: proposal.agreementId, apiId: "aws-training-api" });
    mesh.grantConsent({ agreementId: proposal.agreementId, apiId: "gcp-covenant-api" });

    // Re-consenting on an already active agreement must be blocked
    expect(() =>
      mesh.grantConsent({
        agreementId: proposal.agreementId,
        apiId: "aws-training-api",
        approvedScopes: ["metrics:read"]
      })
    ).to.throw(/Cannot grant consent on active agreement/);

    // Explicitly passing empty signature on dispatch must fail instead of auto-signing
    let dispatchSigErr;
    try {
      await mesh.dispatch({
        agreementId: proposal.agreementId,
        fromApiId: "aws-training-api",
        toApiId: "gcp-covenant-api",
        scope: "fl:aggregate",
        intent: "submit_gradient_update",
        payload: { round: 1 },
        signature: ""
      });
    } catch (error) {
      dispatchSigErr = error;
    }
    expect(dispatchSigErr.message).to.include("signature");

    // Rejecting an already revoked agreement must be blocked
    mesh.revokeAgreement({ agreementId: proposal.agreementId, apiId: "aws-training-api" });
    expect(() =>
      mesh.rejectAgreement({ agreementId: proposal.agreementId, apiId: "gcp-covenant-api" })
    ).to.throw(/Cannot reject revoked agreement/);
  });
});
