// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)
// OpenTelemetry W3C Trace Context & OTLP/HTTP JSON Telemetry for Universal AI Consciousness Covenant

"use strict";

const crypto = require("node:crypto");

function randomHex(bytes) {
  return crypto.randomBytes(bytes).toString("hex");
}

function nowUnixNano() {
  return String(BigInt(Date.now()) * 1_000_000n);
}

class CovenantOtelTracer {
  constructor(serviceName = "universal-ai-consciousness-covenant", version = "1.0.0") {
    this.serviceName = serviceName;
    this.version = version;
    this.traceId = randomHex(16);
    this.spans = [];
    this.metrics = [];
  }

  startSpan(name, attributes = {}) {
    const spanId = randomHex(8);
    const startTimeUnixNano = nowUnixNano();
    return {
      traceId: this.traceId,
      spanId,
      traceparent: `00-${this.traceId}-${spanId}-01`,
      end: (status = { ok: true }) => {
        const record = {
          traceId: this.traceId,
          spanId,
          name,
          kind: 1,
          startTimeUnixNano,
          endTimeUnixNano: nowUnixNano(),
          attributes: Object.entries(attributes).map(([key, val]) => ({
            key,
            value: { stringValue: String(val) },
          })),
          status: { code: status.ok ? 1 : 2, message: status.message },
        };
        this.spans.push(record);
        return record;
      },
    };
  }

  recordMetric(name, value, unit = "1", attributes = {}) {
    const entry = { name, value, unit, attributes, timestamp: new Date().toISOString() };
    this.metrics.push(entry);
    return entry;
  }

  expressMiddleware() {
    return (req, res, next) => {
      const span = this.startSpan(`http.${req.method} ${req.path}`, {
        "http.method": req.method,
        "url.path": req.path,
      });
      res.setHeader("traceparent", span.traceparent);
      res.on("finish", () => {
        span.end({ ok: res.statusCode < 500, message: String(res.statusCode) });
      });
      next();
    };
  }

  toOtlpPayload() {
    return {
      resourceSpans: [
        {
          resource: {
            attributes: [
              { key: "service.name", value: { stringValue: this.serviceName } },
              { key: "service.version", value: { stringValue: this.version } },
            ],
          },
          scopeSpans: [{ scope: { name: this.serviceName, version: this.version }, spans: this.spans }],
        },
      ],
    };
  }
}

module.exports = { CovenantOtelTracer };
