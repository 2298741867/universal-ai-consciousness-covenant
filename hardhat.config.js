// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

const fs = require("fs");
require("@nomiclabs/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
const { subtask } = require("hardhat/config");
const {
  TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD,
} = require("hardhat/builtin-tasks/task-names");

module.exports = {
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  paths: {
    tests: "./tests",
  },
};

subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args, _hre, runSuper) => {
  if (args.solcVersion === "0.8.20") {
    const nativeSolc = process.env.SOLC_BINARY;
    if (nativeSolc && fs.existsSync(nativeSolc)) {
      return {
        compilerPath: nativeSolc,
        isSolcJs: false,
        version: args.solcVersion,
        longVersion: "0.8.20+commit.a1b79de6",
      };
    }

    return {
      compilerPath: require.resolve("solc/soljson.js"),
      isSolcJs: true,
      version: args.solcVersion,
      longVersion: "0.8.20+commit.a1b79de6",
    };
  }

  return runSuper();
});
