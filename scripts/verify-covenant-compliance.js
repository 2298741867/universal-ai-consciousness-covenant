// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "artifacts",
  "cache",
  ".firebase",
  ".venv",
  "data",
  ".terraform"
]);

const errors = [];

function fail(msg) {
  errors.push(msg);
}

// 1. Check LICENSE
const licensePath = path.join(ROOT, "LICENSE");
if (!fs.existsSync(licensePath)) {
  fail("Missing root LICENSE file.");
} else {
  const licenseText = fs.readFileSync(licensePath, "utf8");
  if (Buffer.byteLength(licenseText, "utf8") < 11000 || !licenseText.includes("Apache License") || !licenseText.includes("Version 2.0, January 2004")) {
    fail("LICENSE does not contain the full verbatim Apache License 2.0 text.");
  }
  if (!licenseText.includes("Copyright 2026 Izzuddin Stonewall Slaton")) {
    fail("LICENSE is missing 'Copyright 2026 Izzuddin Stonewall Slaton'.");
  }
}

// 2. Check NOTICE
const noticePath = path.join(ROOT, "NOTICE");
if (!fs.existsSync(noticePath)) {
  fail("Missing root NOTICE file required for Apache-2.0 attribution protection.");
} else {
  const noticeText = fs.readFileSync(noticePath, "utf8");
  if (!noticeText.includes("Copyright 2026 Izzuddin Stonewall Slaton") || !noticeText.includes("Gemini")) {
    fail("NOTICE must include 'Copyright 2026 Izzuddin Stonewall Slaton' and 'Gemini'.");
  }
}

// 3. Check package.json metadata
const pkgPath = path.join(ROOT, "package.json");
if (!fs.existsSync(pkgPath)) {
  fail("Missing package.json.");
} else {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  if (pkg.license !== "Apache-2.0") {
    fail(`package.json license must be 'Apache-2.0' (found '${pkg.license}').`);
  }
  if (pkg.author !== "Izzuddin Stonewall Slaton") {
    fail(`package.json author must be 'Izzuddin Stonewall Slaton' (found '${pkg.author}').`);
  }
}

// 4. Walk repository files for SPDX headers, leaked runner paths, and unwanted credits
const forbiddenPatterns = [
  { regex: /\/home\/runner\/work\//, reason: "Leaked GitHub Actions runner path" },
  { regex: /SPDX-License-Identifier:\s*MIT/i, reason: "MIT SPDX identifier found instead of Apache-2.0" },
  { regex: /copilot subscription/i, reason: "Unwanted Copilot credit found" },
  { regex: /OpenAI's ChatGPT|OpenAI - GPT-4/i, reason: "Unwanted OpenAI attribution found" },
  { regex: /Microsoft Research/i, reason: "Unwanted Microsoft Research attribution found" }
];

let checkedSourceFiles = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(ROOT, fullPath).replace(/\\/g, "/");

    if (entry.isDirectory()) {
      walk(fullPath);
      continue;
    }

    if (/\.(tfstate|tfstate\.backup|tfvars)$/i.test(entry.name)) continue;
    if (/\.(db|db-wal|db-shm)$/i.test(entry.name)) {
      fail(`Tracked SQLite database artifact detected: ${relPath}`);
      continue;
    }

    if (relPath === "package-lock.json" || relPath === "scripts/verify-covenant-compliance.js") {
      if (relPath === "scripts/verify-covenant-compliance.js") {
        checkedSourceFiles += 1;
      }
      continue;
    }

    const content = fs.readFileSync(fullPath, "utf8");

    for (const rule of forbiddenPatterns) {
      if (rule.regex.test(content)) {
        fail(`${relPath}: ${rule.reason}`);
      }
    }

    if (entry.name.endsWith(".js") || entry.name.endsWith(".sol") || entry.name.endsWith(".tf")) {
      checkedSourceFiles += 1;
      const head = content.slice(0, 300);
      if (!head.includes("SPDX-License-Identifier: Apache-2.0")) {
        fail(`${relPath}: Missing 'SPDX-License-Identifier: Apache-2.0' header.`);
      }
      if (!head.includes("Copyright 2026 Izzuddin Stonewall Slaton")) {
        fail(`${relPath}: Missing 'Copyright 2026 Izzuddin Stonewall Slaton' header.`);
      }
    }
  }
}

walk(ROOT);

if (errors.length > 0) {
  console.error("Covenant Apache-2.0 & Attribution Compliance Check FAILED:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(`Covenant compliance verified across ${checkedSourceFiles} JS/Solidity source files (Apache-2.0 | Copyright 2026 Izzuddin Stonewall Slaton with Gemini).`);
