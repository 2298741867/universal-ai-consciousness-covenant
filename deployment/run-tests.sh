#!/bin/bash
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
echo "📊 Test Coverage:"
echo "  • UTC Smart Contract"
echo "  • Federated Learning & Runtime"
echo "  • Multi-Cloud Mesh"
echo "  • AICP Protocol & Conformance"
echo "  • Complete Integration"
echo ""
echo "🚀 Ready for deployment!"
echo ""
