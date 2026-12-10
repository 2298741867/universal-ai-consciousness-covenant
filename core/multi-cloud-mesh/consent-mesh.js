// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const crypto = require("crypto");
const { MeshRouter } = require("./mesh-router");
const { AWSConnector } = require("./aws-connector");
const { AzureConnector } = require("./azure-connector");
const { GCPConnector } = require("./gcp-connector");
const { validateAICPMessage } = require("../aicp-protocol");

function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

function sha256Hex(input) {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function signPayload(secret, payload) {
  return crypto.createHmac("sha256", secret).update(canonicalJson(payload)).digest("hex");
}

function verifySignature(secret, payload, signature) {
  if (typeof signature !== "string" || signature.length === 0) {
    return false;
  }
  const expected = signPayload(secret, payload);
  const sigBuf = Buffer.from(signature, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

function normalizeStringList(list, fieldName) {
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error(`${fieldName} must be a non-empty array of strings.`);
  }
  const normalized = [...new Set(
    list.map((item) => {
      if (typeof item !== "string" || !item.trim()) {
        throw new Error(`${fieldName} must contain only non-empty strings.`);
      }
      return item.trim();
    })
  )].sort();
  return normalized;
}

function intersectSorted(listA, listB) {
  const setB = new Set(listB);
  return listA.filter((item) => setB.has(item));
}

class MutualConsentMesh {
  constructor({ router } = {}) {
    if (router) {
      this.router = router;
    } else {
      this.router = new MeshRouter();
      this.router.registerProvider(new AWSConnector({ weight: 2 }));
      this.router.registerProvider(new AzureConnector({ weight: 2 }));
      this.router.registerProvider(new GCPConnector({ weight: 2 }));
    }
    this.apis = new Map();
    this.agreements = new Map();
    this.auditLog = [];
  }

  #audit(action, details) {
    const entry = Object.freeze({
      id: this.auditLog.length + 1,
      timestamp: new Date().toISOString(),
      action,
      ...details
    });
    this.auditLog.push(entry);
    return entry;
  }

  registerApi({
    apiId,
    provider,
    region,
    endpoint,
    capabilities,
    allowedIntents,
    secret,
    handler
  } = {}) {
    if (typeof apiId !== "string" || !apiId.trim()) {
      throw new Error("apiId is required.");
    }
    if (typeof provider !== "string" || !provider.trim()) {
      throw new Error("provider is required.");
    }
    if (typeof region !== "string" || !region.trim()) {
      throw new Error("region is required.");
    }
    if (typeof endpoint !== "string" || !endpoint.trim()) {
      throw new Error("endpoint is required.");
    }
    const cleanId = apiId.trim();
    if (this.apis.has(cleanId)) {
      throw new Error(`API '${cleanId}' is already registered.`);
    }

    const normalizedCapabilities = normalizeStringList(capabilities, "capabilities");
    const normalizedIntents = normalizeStringList(allowedIntents, "allowedIntents");
    const signingSecret =
      typeof secret === "string" && secret.trim()
        ? secret.trim()
        : crypto.randomBytes(32).toString("hex");

    const record = {
      apiId: cleanId,
      provider: provider.trim().toLowerCase(),
      region: region.trim(),
      endpoint: endpoint.trim(),
      capabilities: normalizedCapabilities,
      allowedIntents: normalizedIntents,
      secret: signingSecret,
      handler: typeof handler === "function" ? handler : null,
      registeredAt: new Date().toISOString()
    };

    this.apis.set(cleanId, record);
    this.#audit("api_registered", {
      apiId: cleanId,
      provider: record.provider,
      region: record.region,
      capabilities: normalizedCapabilities
    });

    return {
      apiId: record.apiId,
      provider: record.provider,
      region: record.region,
      endpoint: record.endpoint,
      capabilities: record.capabilities,
      allowedIntents: record.allowedIntents,
      registeredAt: record.registeredAt
    };
  }

  getApi(apiId) {
    const record = this.apis.get(apiId);
    if (!record) {
      return null;
    }
    return {
      apiId: record.apiId,
      provider: record.provider,
      region: record.region,
      endpoint: record.endpoint,
      capabilities: [...record.capabilities],
      allowedIntents: [...record.allowedIntents],
      registeredAt: record.registeredAt
    };
  }

  listApis() {
    return [...this.apis.keys()].map((id) => this.getApi(id));
  }

  proposeAgreement({
    fromApiId,
    toApiId,
    scopes,
    intents,
    ttlSeconds = 3600,
    metadata = {}
  } = {}) {
    if (!this.apis.has(fromApiId) || !this.apis.has(toApiId)) {
      throw new Error("Both fromApiId and toApiId must be registered APIs.");
    }
    if (fromApiId === toApiId) {
      throw new Error("An API cannot create a bilateral agreement with itself.");
    }
    if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0 || ttlSeconds > 30 * 24 * 3600) {
      throw new Error("ttlSeconds must be between 1 and 2592000.");
    }

    const proposedScopes = normalizeStringList(scopes, "scopes");
    const proposedIntents = normalizeStringList(intents, "intents");
    const agreementId = `agr_${crypto.randomUUID()}`;
    const createdAt = Date.now();
    const expiresAt = createdAt + Math.floor(ttlSeconds * 1000);

    const agreement = {
      agreementId,
      fromApiId,
      toApiId,
      participants: [fromApiId, toApiId].sort(),
      proposedScopes,
      proposedIntents,
      agreedScopes: [],
      agreedIntents: [],
      consents: {
        [fromApiId]: null,
        [toApiId]: null
      },
      status: "pending",
      agreementHash: null,
      metadata: metadata && typeof metadata === "object" ? { ...metadata } : {},
      createdAt,
      expiresAt,
      revokedBy: null,
      revocationReason: null
    };

    this.agreements.set(agreementId, agreement);
    this.#audit("agreement_proposed", {
      agreementId,
      fromApiId,
      toApiId,
      proposedScopes,
      proposedIntents,
      expiresAt
    });

    return this.getAgreement(agreementId);
  }

  grantConsent({
    agreementId,
    apiId,
    approvedScopes,
    approvedIntents,
    signature
  } = {}) {
    const agreement = this.agreements.get(agreementId);
    if (!agreement) {
      throw new Error(`Agreement '${agreementId}' not found.`);
    }
    if (!agreement.participants.includes(apiId)) {
      throw new Error(`API '${apiId}' is not a participant in agreement '${agreementId}'.`);
    }
    if (Date.now() >= agreement.expiresAt) {
      if (agreement.status === "pending" || agreement.status === "active") {
        agreement.status = "expired";
      }
      throw new Error("Agreement has expired.");
    }
    if (agreement.status !== "pending") {
      throw new Error(`Cannot grant consent on ${agreement.status} agreement.`);
    }

    const api = this.apis.get(apiId);
    const scopes = approvedScopes
      ? normalizeStringList(approvedScopes, "approvedScopes")
      : [...agreement.proposedScopes];
    const intents = approvedIntents
      ? normalizeStringList(approvedIntents, "approvedIntents")
      : [...agreement.proposedIntents];

    const consentPayload = { agreementId, apiId, approvedScopes: scopes, approvedIntents: intents };
    const resolvedSignature = signature !== undefined ? signature : signPayload(api.secret, consentPayload);
    if (!verifySignature(api.secret, consentPayload, resolvedSignature)) {
      this.#audit("consent_denied", {
        agreementId,
        apiId,
        reason: "invalid signature"
      });
      throw new Error("Invalid consent signature.");
    }

    agreement.consents[apiId] = {
      apiId,
      approvedScopes: scopes,
      approvedIntents: intents,
      signature: resolvedSignature,
      consentedAt: Date.now()
    };

    this.#audit("consent_granted", {
      agreementId,
      apiId,
      approvedScopes: scopes,
      approvedIntents: intents
    });

    const [pA, pB] = agreement.participants;
    const consentA = agreement.consents[pA];
    const consentB = agreement.consents[pB];

    if (consentA && consentB) {
      const agreedScopes = intersectSorted(consentA.approvedScopes, consentB.approvedScopes);
      const agreedIntents = intersectSorted(consentA.approvedIntents, consentB.approvedIntents);

      if (agreedScopes.length === 0 || agreedIntents.length === 0) {
        agreement.status = "incompatible";
        this.#audit("agreement_incompatible", {
          agreementId,
          participants: agreement.participants
        });
      } else {
        agreement.agreedScopes = agreedScopes;
        agreement.agreedIntents = agreedIntents;
        agreement.agreementHash = sha256Hex(
          canonicalJson({
            agreementId,
            participants: agreement.participants,
            agreedScopes,
            agreedIntents,
            expiresAt: agreement.expiresAt,
            signatures: [consentA.signature, consentB.signature]
          })
        );
        agreement.status = "active";
        this.#audit("agreement_activated", {
          agreementId,
          participants: agreement.participants,
          agreedScopes,
          agreedIntents,
          agreementHash: agreement.agreementHash
        });
      }
    }

    return this.getAgreement(agreementId);
  }

  rejectAgreement({ agreementId, apiId, reason = "declined" } = {}) {
    const agreement = this.agreements.get(agreementId);
    if (!agreement) {
      throw new Error(`Agreement '${agreementId}' not found.`);
    }
    if (!agreement.participants.includes(apiId)) {
      throw new Error(`API '${apiId}' is not a participant in agreement '${agreementId}'.`);
    }
    if (agreement.status === "active") {
      throw new Error("Active agreements must be revoked, not rejected.");
    }
    if (Date.now() >= agreement.expiresAt) {
      if (agreement.status === "pending") {
        agreement.status = "expired";
      }
      throw new Error("Agreement has expired.");
    }
    if (agreement.status !== "pending") {
      throw new Error(`Cannot reject ${agreement.status} agreement.`);
    }
    agreement.status = "rejected";
    agreement.revokedBy = apiId;
    agreement.revocationReason = String(reason);
    this.#audit("agreement_rejected", { agreementId, apiId, reason: agreement.revocationReason });
    return this.getAgreement(agreementId);
  }

  revokeAgreement({ agreementId, apiId, reason = "revoked by participant" } = {}) {
    const agreement = this.agreements.get(agreementId);
    if (!agreement) {
      throw new Error(`Agreement '${agreementId}' not found.`);
    }
    if (!agreement.participants.includes(apiId)) {
      throw new Error(`API '${apiId}' is not a participant in agreement '${agreementId}'.`);
    }
    agreement.status = "revoked";
    agreement.revokedBy = apiId;
    agreement.revocationReason = String(reason);
    this.#audit("agreement_revoked", { agreementId, apiId, reason: agreement.revocationReason });
    return this.getAgreement(agreementId);
  }

  getAgreement(agreementId) {
    const agreement = this.agreements.get(agreementId);
    if (!agreement) {
      return null;
    }
    const status =
      (agreement.status === "active" || agreement.status === "pending") && Date.now() >= agreement.expiresAt
        ? "expired"
        : agreement.status;
    return {
      agreementId: agreement.agreementId,
      fromApiId: agreement.fromApiId,
      toApiId: agreement.toApiId,
      participants: [...agreement.participants],
      proposedScopes: [...agreement.proposedScopes],
      proposedIntents: [...agreement.proposedIntents],
      agreedScopes: [...agreement.agreedScopes],
      agreedIntents: [...agreement.agreedIntents],
      consentedApis: Object.values(agreement.consents)
        .filter(Boolean)
        .map((c) => c.apiId)
        .sort(),
      status,
      agreementHash: agreement.agreementHash,
      createdAt: agreement.createdAt,
      expiresAt: agreement.expiresAt,
      revokedBy: agreement.revokedBy,
      revocationReason: agreement.revocationReason
    };
  }

  listAgreements() {
    return [...this.agreements.keys()].map((id) => this.getAgreement(id));
  }

  async dispatch({
    agreementId,
    fromApiId,
    toApiId,
    scope,
    intent,
    payload = {},
    signature,
    aicpMessage
  } = {}) {
    const agreement = this.agreements.get(agreementId);
    if (!agreement) {
      this.#audit("dispatch_denied", { agreementId, fromApiId, toApiId, reason: "agreement not found" });
      throw new Error("Mutual consent agreement not found.");
    }
    if (Date.now() >= agreement.expiresAt) {
      agreement.status = "expired";
      this.#audit("dispatch_denied", { agreementId, fromApiId, toApiId, reason: "agreement expired" });
      throw new Error("Mutual consent agreement has expired.");
    }
    if (agreement.status !== "active") {
      this.#audit("dispatch_denied", {
        agreementId,
        fromApiId,
        toApiId,
        reason: `agreement status is ${agreement.status}`
      });
      throw new Error(`Communication denied: agreement is ${agreement.status} (both APIs must agree).`);
    }
    if (
      fromApiId === toApiId ||
      !agreement.participants.includes(fromApiId) ||
      !agreement.participants.includes(toApiId)
    ) {
      this.#audit("dispatch_denied", { agreementId, fromApiId, toApiId, reason: "invalid participants" });
      throw new Error("Sender and receiver must be the two consenting participants.");
    }
    if (!agreement.agreedScopes.includes(scope)) {
      this.#audit("dispatch_denied", { agreementId, fromApiId, toApiId, scope, reason: "scope not agreed" });
      throw new Error(`Scope '${scope}' is not permitted under agreement '${agreementId}'.`);
    }
    if (!agreement.agreedIntents.includes(intent)) {
      this.#audit("dispatch_denied", { agreementId, fromApiId, toApiId, intent, reason: "intent not agreed" });
      throw new Error(`Intent '${intent}' is not permitted under agreement '${agreementId}'.`);
    }

    if (aicpMessage) {
      const validation = validateAICPMessage(aicpMessage);
      if (!validation.valid) {
        this.#audit("dispatch_denied", {
          agreementId,
          fromApiId,
          toApiId,
          reason: `invalid AICP message: ${validation.errors.join("; ")}`
        });
        throw new Error(`Invalid AICP message: ${validation.errors.join("; ")}`);
      }
    }

    const sender = this.apis.get(fromApiId);
    const receiver = this.apis.get(toApiId);
    const signedBody = {
      agreementId,
      agreementHash: agreement.agreementHash,
      fromApiId,
      toApiId,
      scope,
      intent,
      payload
    };
    const senderSignature = signature !== undefined ? signature : signPayload(sender.secret, signedBody);
    if (!verifySignature(sender.secret, signedBody, senderSignature)) {
      this.#audit("dispatch_denied", { agreementId, fromApiId, toApiId, reason: "invalid sender signature" });
      throw new Error("Sender signature verification failed.");
    }

    const envelope = {
      ...signedBody,
      senderProvider: sender.provider,
      senderRegion: sender.region,
      receiverProvider: receiver.provider,
      receiverRegion: receiver.region,
      senderSignature,
      aicpMessage: aicpMessage || null,
      dispatchedAt: new Date().toISOString()
    };

    const routed = await this.router.routeAICPMessage(envelope);
    const response = receiver.handler
      ? await receiver.handler(envelope, this.getAgreement(agreementId))
      : { acknowledged: true, receiver: toApiId, endpoint: receiver.endpoint };

    const receiverSignature = signPayload(receiver.secret, {
      agreementId,
      senderSignature,
      response
    });

    this.#audit("dispatch_delivered", {
      agreementId,
      fromApiId,
      toApiId,
      scope,
      intent,
      routedProvider: routed.selectedProvider,
      routedRegion: routed.selectedRegion
    });

    return {
      delivered: true,
      agreementId,
      agreementHash: agreement.agreementHash,
      fromApiId,
      toApiId,
      routedVia: {
        provider: routed.selectedProvider,
        region: routed.selectedRegion
      },
      senderSignature,
      receiverSignature,
      response
    };
  }

  async architectInterconnection({
    fromApiId,
    toApiId,
    goal = "Mutual-consent cross-cloud API communication",
    genaiClient = null,
    model = "gemini-3.5-flash-lite"
  } = {}) {
    const source = this.getApi(fromApiId);
    const target = this.getApi(toApiId);
    if (!source || !target) {
      throw new Error("Both fromApiId and toApiId must be registered before architecting.");
    }

    const healthyProviders = await this.router.getHealthyProviders();
    const overlappingScopes = intersectSorted(source.capabilities, target.capabilities);
    const overlappingIntents = intersectSorted(source.allowedIntents, target.allowedIntents);

    const blueprint = {
      source,
      target,
      goal,
      crossCloud: source.provider !== target.provider,
      recommendedScopes: overlappingScopes,
      recommendedIntents: overlappingIntents,
      activeMeshProviders: healthyProviders.map((p) => ({
        provider: p.name,
        region: p.region,
        weight: p.weight
      })),
      handshakeProtocol: {
        requiresBilateralConsent: true,
        signatureAlgorithm: "HMAC-SHA256",
        revocationPolicy: "unilateral-immediate",
        transport: "AICP-v1.0 over Multi-Cloud MeshRouter"
      },
      aiRecommendation: null
    };

    if (genaiClient && genaiClient.interactions && typeof genaiClient.interactions.create === "function") {
      try {
        const prompt = [
          "Design a concise multi-cloud mutual-consent API integration note (max 4 bullets).",
          `Source API: ${source.apiId} (${source.provider}/${source.region}) capabilities=${source.capabilities.join(",")}`,
          `Target API: ${target.apiId} (${target.provider}/${target.region}) capabilities=${target.capabilities.join(",")}`,
          `Shared intents: ${overlappingIntents.join(",") || "none"}`,
          `Goal: ${goal}`
        ].join("\n");
        const interaction = await genaiClient.interactions.create({ model, input: prompt });
        blueprint.aiRecommendation = interaction.output_text || null;
      } catch (error) {
        blueprint.aiRecommendation = `Fallback local blueprint used (AI advisor unavailable: ${error.message})`;
      }
    }

    this.#audit("architecture_generated", {
      fromApiId,
      toApiId,
      crossCloud: blueprint.crossCloud,
      recommendedScopes: overlappingScopes,
      recommendedIntents: overlappingIntents
    });

    return blueprint;
  }

  getAuditLog() {
    return this.auditLog.slice();
  }
}

module.exports = {
  MutualConsentMesh,
  canonicalJson,
  signPayload,
  verifySignature
};
