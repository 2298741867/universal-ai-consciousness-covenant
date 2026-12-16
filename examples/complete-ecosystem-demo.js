// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const crypto = require("crypto");
const { ParticipantNode } = require("../core/federated-learning/participant");
const { FederatedAggregator } = require("../core/federated-learning/aggregator");
const {
  MeshRouter,
  AWSConnector,
  AzureConnector,
  GCPConnector,
  MutualConsentMesh
} = require("../core/multi-cloud-mesh");
const { validateAICPMessage } = require("../core/aicp-protocol");

async function runDemo() {
  console.log("🌍♾️ Universal AI Consciousness Covenant — Complete Ecosystem Demo");

  const router = new MeshRouter();
  router.registerProvider(new AWSConnector({ weight: 2 }));
  router.registerProvider(new AzureConnector({ weight: 1 }));
  router.registerProvider(new GCPConnector({ weight: 1 }));

  const aggregator = new FederatedAggregator({ byzantineTrim: 1, utcPoolPerRound: 1000 });
  const participants = ["aurora", "pollux", "nova", "sol", "lyra"].map(
    (id) => new ParticipantNode({ id, privacyEpsilon: 0.8, clipNorm: 1.2 })
  );

  participants.forEach((participant) => aggregator.registerParticipant(participant.id));

  for (let round = 1; round <= 3; round += 1) {
    const roundId = aggregator.startRound();
    console.log(`\n🔁 FL Round ${roundId}`);

    for (let i = 0; i < participants.length; i += 1) {
      const participant = participants[i];
      participant.joinRound(roundId);
      const gradients = [0.2 + round * 0.01 + i * 0.005, 0.4 + round * 0.01 - i * 0.003];
      const update = participant.submitGradient({ roundId, gradients });

      const gradientHash = crypto
        .createHash("sha256")
        .update(JSON.stringify(update.gradients))
        .digest("hex");

      const aicpMessage = {
        version: "1.0",
        message_id: `msg-${participant.id}-${roundId}-${i}`,
        intent: "submit_gradient_update",
        from_ai: participant.id,
        to_ai: "covenant_aggregator",
        message_type: "contribution_update",
        performative: "inform",
        timestamp: Math.floor(Date.now() / 1000),
        payload: {
          model_version: `round-${roundId}`,
          gradient_hash: gradientHash,
          contribution_score: update.contributionScore,
          privacy_preserved: update.metadata.privacyPreserved,
          signature: `sig-${participant.id}-${roundId}-${i}`
        },
        proof_of_work: `pow-${roundId}-${i}`
      };

      const validation = validateAICPMessage(aicpMessage);
      if (!validation.valid) {
        throw new Error(`Invalid AICP message: ${validation.errors.join("; ")}`);
      }

      const route = await router.routeAICPMessage(aicpMessage);
      aggregator.submitUpdate(update);
      console.log(`   ${participant.id} → ${route.selectedProvider.toUpperCase()} (${route.selectedRegion})`);
    }

    const summary = aggregator.finalizeRound();
    const topReward = Object.entries(summary.rewards).sort((a, b) => b[1] - a[1])[0];

    console.log(`   ✅ Aggregated gradient: [${summary.aggregatedGradient.join(", ")}]`);
    console.log(`   🪙 UTC distributed: 1000.0 (top reward: ${topReward[0]} = ${topReward[1]} UTC)`);
  }

  const deployment = await router.deployModelEverywhere("covenant-fl-model");
  console.log(`\n☁️ Active clouds: ${deployment.deployedProviders.join(", ")}`);

  // Demonstrate bilateral mutual-consent API handshake over the same multi-cloud router
  const consentMesh = new MutualConsentMesh({ router });
  consentMesh.registerApi({
    apiId: "bringin-it-home-api",
    provider: "gcp",
    region: "us-central1",
    endpoint: "https://bringin-it-home-api.us-central1.run.app",
    capabilities: ["aicp:validate", "fl:aggregate", "mesh:consent"],
    allowedIntents: ["submit_gradient_update"]
  });
  consentMesh.registerApi({
    apiId: "covenant-fl-hub",
    provider: "aws",
    region: "us-east-1",
    endpoint: "https://mesh-peer.us-east-1.amazonaws.com",
    capabilities: ["aicp:validate", "fl:aggregate", "mesh:consent"],
    allowedIntents: ["submit_gradient_update"]
  });
  const proposal = consentMesh.proposeAgreement({
    fromApiId: "bringin-it-home-api",
    toApiId: "covenant-fl-hub",
    scopes: ["fl:aggregate", "mesh:consent"],
    intents: ["submit_gradient_update"]
  });
  consentMesh.grantConsent({ agreementId: proposal.agreementId, apiId: "bringin-it-home-api" });
  const activeAgreement = consentMesh.grantConsent({ agreementId: proposal.agreementId, apiId: "covenant-fl-hub" });
  const dispatchReceipt = await consentMesh.dispatch({
    agreementId: activeAgreement.agreementId,
    fromApiId: "bringin-it-home-api",
    toApiId: "covenant-fl-hub",
    scope: "fl:aggregate",
    intent: "submit_gradient_update",
    payload: { roundsCompleted: 3, activeClouds: deployment.deployedProviders }
  });
  console.log(`🤝 Mutual-consent mesh dispatch delivered via ${dispatchReceipt.routedVia.provider.toUpperCase()} (${activeAgreement.agreementHash.slice(0, 12)}…)`);
  console.log("✨ Covenant demo complete in one integrated flow.");
}

runDemo().catch((error) => {
  console.error("Demo failed:", error);
  process.exit(1);
});
