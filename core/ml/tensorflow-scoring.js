// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)
// TensorFlow.js-compatible Federated Learning & Telemetry Scoring Engine

"use strict";

function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

function normalizeFeatures({ latencyMs = 100, uptimePct = 99.9, solarDriftDays = 0, covenantSignals = 9 }) {
  return [
    Math.max(0, Math.min(1, 1 - latencyMs / 2000)),
    Math.max(0, Math.min(1, uptimePct / 100)),
    Math.max(0, Math.min(1, 1 - Math.abs(solarDriftDays) / 14)),
    Math.max(0, Math.min(1, covenantSignals / 9)),
  ];
}

async function scoreContributionTensor(input) {
  const weights = [0.28, 0.37, 0.15, 0.2];
  const bias = -0.35;
  const features = normalizeFeatures(input);
  let backend = "deterministic-tensor-fallback";
  let linear = bias;

  try {
    const tf = require("@tensorflow/tfjs");
    backend = "tensorflowjs";
    const x = tf.tensor1d(features);
    const w = tf.tensor1d(weights);
    const prod = x.mul(w);
    const sum = prod.sum();
    linear += Number(sum.dataSync()[0] || 0);
    sum.dispose();
    prod.dispose();
    w.dispose();
    x.dispose();
  } catch {
    for (let i = 0; i < features.length; i++) linear += features[i] * weights[i];
  }

  const healthScore = Number(sigmoid(linear * 4.2).toFixed(4));
  const status = healthScore >= 0.72 ? "OPTIMAL" : healthScore >= 0.45 ? "DEGRADED" : "ANOMALY";
  return { backend, healthScore, anomalyProbability: Number((1 - healthScore).toFixed(4)), status, features };
}

module.exports = { normalizeFeatures, scoreContributionTensor };
