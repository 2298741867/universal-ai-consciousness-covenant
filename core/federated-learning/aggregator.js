// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

class FederatedAggregator {
  constructor({ byzantineTrim = 1, utcPoolPerRound = 1000 } = {}) {
    if (!Number.isInteger(byzantineTrim) || byzantineTrim < 0) {
      throw new Error("byzantineTrim must be a non-negative integer.");
    }
    if (!Number.isFinite(utcPoolPerRound) || utcPoolPerRound <= 0) {
      throw new Error("utcPoolPerRound must be a positive finite number.");
    }

    this.byzantineTrim = byzantineTrim;
    this.utcPoolPerRound = utcPoolPerRound;
    this.roundId = 0;
    this.participants = new Set();
    this.updates = [];
    this.roundHistory = [];
  }

  registerParticipant(participantId) {
    if (!participantId || typeof participantId !== "string" || !participantId.trim()) {
      throw new Error("participantId is required.");
    }

    this.participants.add(participantId);
  }

  startRound() {
    this.roundId += 1;
    this.updates = [];
    return this.roundId;
  }

  submitUpdate(update) {
    if (!update || typeof update !== "object") {
      throw new Error("update payload is required.");
    }

    if (this.roundId < 1) {
      throw new Error("No active round. Call startRound() first.");
    }

    if (!this.participants.has(update.participantId)) {
      throw new Error("Participant is not registered.");
    }

    if (update.roundId !== this.roundId) {
      throw new Error("Update round does not match active round.");
    }

    if (this.updates.some((existing) => existing.participantId === update.participantId)) {
      throw new Error("Participant has already submitted an update for this round.");
    }

    if (!Array.isArray(update.gradients) || update.gradients.length === 0) {
      throw new Error("update.gradients must be a non-empty array.");
    }

    if (!update.gradients.every(Number.isFinite)) {
      throw new Error("update.gradients must contain only finite numeric values.");
    }

    if (this.updates.length > 0 && update.gradients.length !== this.updates[0].gradients.length) {
      throw new Error("update.gradients must match the active round gradient dimensions.");
    }

    this.updates.push(update);
  }

  finalizeRound() {
    if (this.updates.length === 0) {
      throw new Error("No updates submitted for active round.");
    }

    const aggregatedGradient = this.#trimmedMean(this.updates.map((item) => item.gradients));
    const rewardMap = this.#distributeRewards(this.updates);

    const summary = {
      roundId: this.roundId,
      participantCount: this.updates.length,
      aggregatedGradient,
      rewards: rewardMap
    };

    this.roundHistory.push(summary);
    return summary;
  }

  #trimmedMean(gradientsList) {
    const dimensions = gradientsList[0].length;
    const trim = Math.min(this.byzantineTrim, Math.floor((gradientsList.length - 1) / 2));

    const aggregate = [];

    for (let index = 0; index < dimensions; index += 1) {
      const values = gradientsList.map((gradient) => gradient[index]).sort((a, b) => a - b);
      const trimmed = values.slice(trim, values.length - trim);
      const mean = trimmed.reduce((sum, value) => sum + value, 0) / trimmed.length;
      aggregate.push(Number(mean.toFixed(6)));
    }

    return aggregate;
  }

  #distributeRewards(updates) {
    // Equal distribution: the round pool is split evenly among every
    // participant who contributed an update this round.
    const uniqueParticipants = [...new Set(updates.map((update) => update.participantId))];
    const equalShare = this.utcPoolPerRound / uniqueParticipants.length;

    return uniqueParticipants.reduce((result, participantId) => {
      result[participantId] = Number(equalShare.toFixed(4));
      return result;
    }, {});
  }
}

module.exports = {
  FederatedAggregator
};
