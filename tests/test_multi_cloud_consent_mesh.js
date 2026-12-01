// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const { expect } = require("chai");
const request = require("supertest");
const { MutualConsentMesh, signPayload } = require("../core/multi-cloud-mesh/consent-mesh");
const { createConsentGateway } = require("../core/multi-cloud-mesh/consent-gateway");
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
});
