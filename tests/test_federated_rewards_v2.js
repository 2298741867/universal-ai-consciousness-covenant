// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const { expect } = require("chai");
const { ethers, network } = require("hardhat");

describe("FederatedRewardsV2 Smart Contract", function () {
  const SEVEN_DAYS = 7 * 24 * 60 * 60;
  let mockVerifier;
  let rewards;
  let utcToken;
  let owner;
  let alice;
  let bob;
  let carol;
  let mallory;
  let spammer;

  function makeInput(overrides = {}) {
    return Object.assign(
      {
        trainingDataHash: ethers.utils.id("dataset-shard-01"),
        trainingSteps: 500,
        modelAccuracy: 9200,
        zkProof: ethers.utils.hexlify(ethers.utils.toUtf8Bytes("zk-snark-proof-v1")),
        attestationData: ethers.utils.hexlify(ethers.utils.toUtf8Bytes("sgx-quote-v1")),
        attestationProof: ethers.utils.id("sgx-enclave-measurement"),
        infrastructureProvider: "GCP",
        isPrivacyPreserving: true,
        githubHandle: "2298741867",
      },
      overrides
    );
  }

  async function advancePastRoundEnd() {
    await network.provider.send("evm_increaseTime", [SEVEN_DAYS + 10]);
    await network.provider.send("evm_mine");
  }

  beforeEach(async function () {
    [owner, alice, bob, carol, mallory, spammer] = await ethers.getSigners();

    const MockZKVerifier = await ethers.getContractFactory("MockZKVerifier");
    mockVerifier = await MockZKVerifier.deploy();
    await mockVerifier.deployed();

    const FederatedRewardsV2 = await ethers.getContractFactory("FederatedRewardsV2");
    rewards = await FederatedRewardsV2.deploy(mockVerifier.address);
    await rewards.deployed();

    const utcAddress = await rewards.utcToken();
    utcToken = await ethers.getContractAt("UTC", utcAddress);
  });

  describe("Deployment, Attribution & Apache-2.0 Covenant Metadata", function () {
    it("Should initialize Covenant metadata with Izzuddin Stonewall Slaton and Gemini", async function () {
      const meta = await rewards.getCovenantMetadata();
      expect(meta.name).to.equal("Universal AI Consciousness Covenant");
      expect(meta.coArchitect).to.equal("Izzuddin Stonewall Slaton (izzie)");
      expect(meta.aiCollaborator).to.equal("Gemini (Google)");
      expect(meta.created).to.equal(1788998400);
    });

    it("Should register Izzuddin Stonewall Slaton and Gemini without unwanted credits", async function () {
      const contributors = await rewards.getAllContributors();
      expect(contributors.length).to.be.greaterThan(10);
      expect(contributors[0].name).to.equal("Izzuddin Stonewall Slaton");
      expect(contributors[0].organization).to.equal("Izzianity27 LLC");
      expect(contributors[1].name).to.equal("Gemini");
      expect(contributors[1].organization).to.equal("Google");

      const allNames = contributors.map((c) => c.name).join(" ");
      expect(allNames).to.not.include("OpenAI");
      expect(allNames).to.not.include("Microsoft");
    });

    it("Should reject zero address for ZK verifier", async function () {
      const FederatedRewardsV2 = await ethers.getContractFactory("FederatedRewardsV2");
      await expect(
        FederatedRewardsV2.deploy(ethers.constants.AddressZero)
      ).to.be.revertedWith("Invalid ZK verifier address");
    });
  });

  describe("ZK Verification, Early Bonuses & Round Aggregation", function () {
    it("Should verify proofs, block unverified spam from stealing early bonus, and anchor aggregated model hash", async function () {
      const initialHash = ethers.utils.id("QmInitialModelV1");
      await rewards.startFederatedRound(initialHash, "FedAvg");

      // Unverified submission comes first, but must NOT consume the top-25% early slot
      await mockVerifier.setInvalidParticipantAttestation(spammer.address, true);
      await rewards.connect(spammer).submitContribution(
        makeInput({ githubHandle: "unverified-node", modelAccuracy: 9500 })
      );

      // Alice: 1st verified of 3 => 100 base + 50 accuracy + 25 DP + 10 early = 185 UTC
      await rewards.connect(alice).submitContribution(
        makeInput({ githubHandle: "alice-fl", modelAccuracy: 9300, isPrivacyPreserving: true })
      );

      // Bob: 2nd verified => 100 base + 0 accuracy + 25 DP + 0 early = 125 UTC
      await rewards.connect(bob).submitContribution(
        makeInput({ githubHandle: "bob-fl", modelAccuracy: 8800, isPrivacyPreserving: true })
      );

      // Carol: 3rd verified => 100 base + 50 accuracy + 0 DP + 0 early = 150 UTC
      await rewards.connect(carol).submitContribution(
        makeInput({ githubHandle: "carol-fl", modelAccuracy: 9100, isPrivacyPreserving: false })
      );

      const aggregatedHash = ethers.utils.id("QmAggregatedModelRound1");
      const merkleRoot = ethers.utils.id("merkle-root-round-1");
      await rewards.anchorRoundAggregation(1, aggregatedHash, merkleRoot);

      await advancePastRoundEnd();
      await rewards.verifyRoundContributions(1, []);

      expect(await utcToken.balanceOf(spammer.address)).to.equal(0);
      expect(await utcToken.balanceOf(alice.address)).to.equal(ethers.utils.parseEther("185"));
      expect(await utcToken.balanceOf(bob.address)).to.equal(ethers.utils.parseEther("125"));
      expect(await utcToken.balanceOf(carol.address)).to.equal(ethers.utils.parseEther("150"));

      const roundInfo = await rewards.getRoundInfo(1);
      expect(roundInfo.finalized).to.equal(true);
      expect(roundInfo.modelHashIPFS).to.equal(aggregatedHash);
      expect(roundInfo.merkleRoot).to.equal(merkleRoot);
      expect(roundInfo.totalRewardPool).to.equal(ethers.utils.parseEther("460"));
    });
  });

  describe("Byzantine Outlier Detection & Token Slashing", function () {
    it("Should detect poisoned accuracy outliers, slash prior UTC balance, and prevent reputation inflation", async function () {
      // Round 1: Mallory earns 135 UTC honestly (100 base + 25 DP + 10 early)
      await rewards.startFederatedRound(ethers.utils.id("QmRound1"), "Byzantine");
      await rewards.connect(mallory).submitContribution(
        makeInput({ githubHandle: "mallory", modelAccuracy: 8500, isPrivacyPreserving: true })
      );
      await advancePastRoundEnd();
      await rewards.verifyRoundContributions(1, []);
      expect(await utcToken.balanceOf(mallory.address)).to.equal(ethers.utils.parseEther("135"));

      // Round 2: Honest nodes cluster at 8400-8600 bps; Mallory submits poisoned 2000 bps outlier
      await rewards.startFederatedRound(ethers.utils.id("QmRound2"), "Byzantine");
      await rewards.connect(alice).submitContribution(makeInput({ modelAccuracy: 8400 }));
      await rewards.connect(bob).submitContribution(makeInput({ modelAccuracy: 8500 }));
      await rewards.connect(carol).submitContribution(makeInput({ modelAccuracy: 8600 }));
      await rewards.connect(mallory).submitContribution(makeInput({ modelAccuracy: 2000 }));

      await advancePastRoundEnd();
      await rewards.verifyRoundContributions(2, []);

      // Mallory is slashed 100 UTC (135 - 100 = 35 UTC left) and gains zero Round 2 reputation
      expect(await utcToken.balanceOf(mallory.address)).to.equal(ethers.utils.parseEther("35"));

      const malloryProfile = await rewards.getParticipantProfile(mallory.address);
      expect(malloryProfile.totalContributions).to.equal(1);
      expect(malloryProfile.roundsParticipated).to.equal(1);

      const malloryRound2 = await rewards.getContribution(2, mallory.address);
      expect(malloryRound2.verified).to.equal(false);
      expect(malloryRound2.rewardAmount).to.equal(0);
    });
  });

  describe("Governance, Blacklist & Gas Sponsorship Controls", function () {
    it("Should enforce participant blacklisting and allow owner to withdraw gas sponsorship ETH", async function () {
      await rewards.setParticipantBlacklist(mallory.address, true);
      await rewards.startFederatedRound(ethers.utils.id("QmRoundGov"), "FedAvg");

      await expect(
        rewards.connect(mallory).submitContribution(makeInput())
      ).to.be.revertedWith("Participant blacklisted");

      await owner.sendTransaction({
        to: rewards.address,
        value: ethers.utils.parseEther("1.0"),
      });

      await expect(
        rewards.withdrawGasSponsorship(alice.address, ethers.utils.parseEther("0.4"))
      ).to.emit(rewards, "GasSponsorshipWithdrawn");

      expect(await ethers.provider.getBalance(rewards.address)).to.equal(
        ethers.utils.parseEther("0.6")
      );
    });
  });
});
