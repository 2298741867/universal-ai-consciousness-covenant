# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)
# Production image for the Bringin' It Home API.
# Used by Google Cloud Run, Render, and Railway.
FROM node:24-bookworm-slim

WORKDIR /srv

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
  && npm cache clean --force

COPY LICENSE NOTICE ./
COPY core/aicp-protocol ./core/aicp-protocol
COPY core/multi-cloud-mesh/*.js ./core/multi-cloud-mesh/
COPY app/bringin-it-home/*.js ./app/bringin-it-home/
COPY app/bringin-it-home/public ./app/bringin-it-home/public

ENV NODE_ENV=production \
    PORT=8080 \
    BRINGIN_HOME_DATA_DIR=/data

RUN mkdir -p /data && chown node:node /data
USER node

EXPOSE 8080
CMD ["node", "app/bringin-it-home/server.js"]
