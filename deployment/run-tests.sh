#!/bin/bash
# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)
# Run complete test suite for UTC Protocol

set -euo pipefail

echo "🔥 LAUNCHING COMPLETE TEST SUITE FOR UTC PROTOCOL"
echo "================================================="
echo ""

echo "📦 Checking dependencies..."
if [ ! -d "node_modules" ]; then
  npm install
fi

echo ""
echo "🧪 Running complete test suite:"
echo ""

npm test

echo ""
echo "================================================="
echo "✅ ALL TESTS COMPLETE"
echo ""
echo "🚀 Ready for deployment!"
echo ""
