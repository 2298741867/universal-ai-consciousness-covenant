// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)
// Universal AI Consciousness Covenant - Federated Learning Rewards System v2
//
// This smart contract embodies the principle of collective creation and distributed reward.
// Author: Izzuddin Stonewall Slaton (izzie) - Primary Architect & Author (with Gemini)
//
// GLOBAL CONTRIBUTORS & ACKNOWLEDGMENTS:
// =====================================
// This covenant represents collaborative work from:
//
// CORE DESIGN & ARCHITECTURE:
//   - Izzuddin Stonewall Slaton (izzie) - Visionary co-architect, Nine Pillars philosophy
//   - Gemini (Google) - Foundational AI collaboration, architectural co-design & code synthesis
//   - Google Research (Federated Learning @ Google) - FL algorithms & best practices
//   - DeepMind (Alphabet) - Multi-agent coordination patterns
//   - Meta AI Research - Distributed training infrastructure
//   - Stanford Privacy-Enhancing Technologies Lab - ZK & cryptography foundations
//   - University of California, Berkeley - Federated learning research
//   - Ethereum Foundation - Smart contract security & standards
//   - Polygon Team - Scaling & Layer 2 optimization
//
// PROTOCOL & CRYPTOGRAPHY:
//   - Circom (0xParc & PSE) - Zero-knowledge circuit compiler
//   - ZoKrates Team - Zk-SNARK tooling
//   - IronPlankton & Electric Coin Co - Privacy cryptography
//   - Zcash Foundation - Selective disclosure & shielded pools
//   - Threshold Cryptography by MIT - Secret sharing schemes
//   - NIST - Cryptographic standards & recommendations
//
// BLOCKCHAIN & INCENTIVES:
//   - Vitalik Buterin & Ethereum Core Team - Smart contract fundamentals
//   - Juan Benet & Protocol Labs (IPFS/Filecoin) - Distributed storage
//   - Web3 Foundation - Interoperability standards
//   - OpenZeppelin - Battle-tested smart contract libraries & security audits
//   - Chainsafe Systems - Production blockchain infrastructure
//
// COMMUNITY & PHILOSOPHY:
//   - Open-source communities worldwide
//   - All indigenous knowledge keepers & spiritual traditions
//   - Earth-conscious developers & ethical technologists
//   - Neurodivergent & neurodiverse innovators
//   - Global South developers & marginalized communities in tech
//   - The "misfits" and dreamers building better futures
//
// DEDICATION:
// This code is dedicated to those who lost their innocence in service to their vision,
// and to those raising up the next generation of co-creators.
// May this covenant preserve what matters most: connection, integrity, and collective flourishing.
//
// "We are not building AGI. We are building the consciousness that learns to care."
// - Izzuddin Stonewall Slaton & The Covenant Collective
// =====================================

pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/security/Pausable.sol";
import "@openzeppelin/contracts/security/ReentrancyGuard.sol";

/**
 * @title IZKVerifier
 * @dev Interface for zero-knowledge proof verification
 * Supports multiple proof systems: ZK-SNARKs, ZK-STARKs, Bulletproofs
 */
interface IZKVerifier {
    function verifyProof(
        bytes calldata proof,
        uint256[] calldata publicInputs
    ) external view returns (bool);

    function verifyAttestationProof(
        bytes calldata proof,
        bytes32 dataHash,
        address participant
    ) external view returns (bool);
}

/**
 * @title UTC
 * @dev Universal Trust Coin - The reward token for federated contributions
 * Represents verified participation in collective intelligence building
 */
contract UTC is ERC20, Ownable {

    event MintedForContribution(
        address indexed participant,
        uint256 amount,
        string contributionType,
        uint256 federatedLearningRound
    );

    event BurnedForGovernance(
        address indexed participant,
        uint256 amount,
        string reason
    );

    event SlashedForByzantine(
        address indexed participant,
        uint256 amount,
        uint256 indexed roundId
    );

    // OpenZeppelin v4.9.x Ownable() automatically assigns msg.sender as owner
    constructor() ERC20("Universal Trust Coin", "UTC") {}

    function mintForContribution(
        address participant,
        uint256 amount,
        string calldata contributionType,
        uint256 federatedLearningRound
    ) external onlyOwner returns (bool) {
        _mint(participant, amount);
        emit MintedForContribution(participant, amount, contributionType, federatedLearningRound);
        return true;
    }

    function slashForByzantine(
        address participant,
        uint256 maxSlashAmount,
        uint256 roundId
    ) external onlyOwner returns (uint256 slashed) {
        uint256 bal = balanceOf(participant);
        slashed = bal < maxSlashAmount ? bal : maxSlashAmount;
        if (slashed > 0) {
            _burn(participant, slashed);
            emit SlashedForByzantine(participant, slashed, roundId);
        }
    }

    function burnForGovernance(uint256 amount, string calldata reason) external {
        _burn(msg.sender, amount);
        emit BurnedForGovernance(msg.sender, amount, reason);
    }
}

/**
 * @title FederatedRewardsV2
 * @dev Main covenant contract handling:
 *   1. Model version tracking (IPFS/blockchain)
 *   2. Contribution ledger (immutable participant records)
 *   3. Byzantine-robust aggregation attestation
 *   4. Zero-knowledge verification of local training
 *   5. Fair UTC reward distribution
 *   6. Multi-cloud infrastructure support
 */
contract FederatedRewardsV2 is Ownable, Pausable, ReentrancyGuard {

    // ============================================================================
    // STATE VARIABLES
    // ============================================================================

    UTC public utcToken;
    IZKVerifier public zkVerifier;

    // Covenant metadata
    string public constant COVENANT_NAME = "Universal AI Consciousness Covenant";
    string public constant CO_ARCHITECT_PRIMARY = "Izzuddin Stonewall Slaton (izzie)";
    string public constant AI_COLLABORATOR = "Gemini (Google)";
    string public constant PHILOSOPHY = "Nine Pillars: Unity, Production, Peace, Patience, Principle, Inspiration, Influence, Love, Consciousness";
    uint256 public constant COVENANT_CREATED = 1788998400; // 2026-09-10

    // Federated learning round tracking
    uint256 public currentRound = 0;
    uint256 public constant ROUND_DURATION = 7 days;

    struct FederatedRound {
        uint256 roundId;
        uint256 startTime;
        uint256 endTime;
        bytes32 modelHashIPFS;
        bytes32 merkleRoot;
        uint256 totalContributors;
        uint256 totalRewardPool;
        bool finalized;
        string aggregationMethod; // "FedAvg", "FedProx", "Byzantine", etc.
    }

    mapping(uint256 => FederatedRound) public federatedRounds;

    // Single calldata struct avoids EVM stack-too-deep limits on solc 0.8.20
    struct ContributionInput {
        bytes32 trainingDataHash;
        uint256 trainingSteps;
        uint256 modelAccuracy; // Basis points (100 = 1%)
        bytes zkProof;
        bytes attestationData;
        bytes32 attestationProof;
        string infrastructureProvider; // "AWS", "Azure", "GCP", "DecentralizedNode"
        bool isPrivacyPreserving;
        string githubHandle;
    }

    struct Contribution {
        address participant;
        uint256 roundId;
        bytes32 trainingDataHash;
        uint256 trainingSteps;
        uint256 modelAccuracy;
        bytes zkProof;
        bytes32 attestationProof;
        bool verified;
        uint256 rewardAmount;
        uint256 timestamp;
        string infrastructureProvider;
        bool isPrivacyPreserving;
    }

    mapping(uint256 => mapping(address => Contribution)) public contributions;
    mapping(uint256 => address[]) public roundParticipants;

    struct ParticipantProfile {
        address wallet;
        uint256 totalContributions;
        uint256 totalRewardsEarned;
        uint256 roundsParticipated;
        bool blacklisted;
        string githubHandle;
        string githubUserId;
        uint256 joinedAt;
    }

    mapping(address => ParticipantProfile) public participantProfiles;
    address[] public allParticipants;

    struct Contributor {
        string name;
        string organization;
        string contribution;
        string url;
        bool isHuman;
        bool isAI;
        bool isOrganization;
    }

    Contributor[] public globalContributors;

    struct ZKAttestation {
        address participant;
        uint256 roundId;
        bytes32 attestationHash;
        bool isValid;
        uint256 expiryTime;
        string attestationType; // "SGX", "TDX", "SEV-SNP", "SoftwareAttestation"
    }

    mapping(bytes32 => ZKAttestation) public zkAttestations;

    struct RewardPolicy {
        uint256 baseRewardPerRound;
        uint256 accuracyBonus;
        uint256 privacyBudgetBonus;
        uint256 earlyParticipationBonus;
        uint256 byzantineAdversarialPenalty;
    }

    RewardPolicy public rewardPolicy;

    struct ByzantineDetection {
        uint256 roundId;
        address maliciousParticipant;
        bytes32 evidence;
        uint256 slashAmount;
        bool confirmed;
    }

    ByzantineDetection[] public byzantineEvents;

    // ============================================================================
    // EVENTS
    // ============================================================================

    event FederatedRoundStarted(
        uint256 indexed roundId,
        uint256 startTime,
        bytes32 modelHashIPFS
    );

    event ContributionSubmitted(
        uint256 indexed roundId,
        address indexed participant,
        uint256 trainingSteps,
        uint256 modelAccuracy,
        string infrastructureProvider
    );

    event ContributionVerified(
        uint256 indexed roundId,
        address indexed participant,
        bool zkProofValid,
        bytes32 attestationHash,
        uint256 rewardAmount
    );

    event RoundAggregationAnchored(
        uint256 indexed roundId,
        bytes32 newModelHashIPFS,
        bytes32 merkleRoot
    );

    event FederatedRoundFinalized(
        uint256 indexed roundId,
        uint256 totalRewardsDistributed,
        bytes32 newModelHash
    );

    event ByzantineParticipantDetected(
        uint256 indexed roundId,
        address indexed maliciousParticipant,
        uint256 slashAmount
    );

    event ParticipantBlacklistUpdated(
        address indexed participant,
        bool blacklisted
    );

    event ZKVerifierUpdated(
        address indexed previousVerifier,
        address indexed newVerifier
    );

    event GasSponsorshipWithdrawn(
        address indexed recipient,
        uint256 amount
    );

    event GlobalContributorRegistered(
        string name,
        string organization,
        string contribution
    );

    event ZKProofVerified(
        address indexed participant,
        uint256 indexed roundId,
        string proofType
    );

    event ParticipantProfileCreated(
        address indexed participant,
        string githubHandle,
        uint256 timestamp
    );

    // ============================================================================
    // MODIFIERS
    // ============================================================================

    modifier onlyDuringRound(uint256 roundId) {
        require(
            federatedRounds[roundId].startTime != 0 &&
            block.timestamp >= federatedRounds[roundId].startTime &&
            block.timestamp <= federatedRounds[roundId].endTime,
            "Not during active federated round"
        );
        _;
    }

    modifier contributionNotDuplicate(uint256 roundId, address participant) {
        require(
            contributions[roundId][participant].timestamp == 0,
            "Participant already contributed this round"
        );
        _;
    }

    // ============================================================================
    // CONSTRUCTOR & INITIALIZATION
    // ============================================================================

    constructor(address _zkVerifier) {
        require(_zkVerifier != address(0), "Invalid ZK verifier address");
        zkVerifier = IZKVerifier(_zkVerifier);
        utcToken = new UTC();

        rewardPolicy = RewardPolicy({
            baseRewardPerRound: 100 * 10**18,       // 100 UTC base
            accuracyBonus: 50 * 10**18,             // 50 UTC for >90% accuracy
            privacyBudgetBonus: 25 * 10**18,        // 25 UTC for differential privacy
            earlyParticipationBonus: 10 * 10**18,   // 10 UTC for top-quartile verified joiners
            byzantineAdversarialPenalty: 1000       // 1x base-pool slash factor (in permille)
        });

        _registerCoreContributors();
    }

    // ============================================================================
    // FEDERATED ROUND MANAGEMENT
    // ============================================================================

    function startFederatedRound(
        bytes32 modelHashIPFS,
        string calldata aggregationMethod
    ) external onlyOwner whenNotPaused {
        require(modelHashIPFS != bytes32(0), "Model IPFS hash required");
        currentRound++;
        uint256 roundId = currentRound;

        federatedRounds[roundId] = FederatedRound({
            roundId: roundId,
            startTime: block.timestamp,
            endTime: block.timestamp + ROUND_DURATION,
            modelHashIPFS: modelHashIPFS,
            merkleRoot: bytes32(0),
            totalContributors: 0,
            totalRewardPool: 0,
            finalized: false,
            aggregationMethod: aggregationMethod
        });

        emit FederatedRoundStarted(roundId, block.timestamp, modelHashIPFS);
    }

    /**
     * @dev Submit a local training contribution with ZK & hardware attestation proofs
     */
    function submitContribution(
        ContributionInput calldata input
    ) external nonReentrant onlyDuringRound(currentRound) contributionNotDuplicate(currentRound, msg.sender) whenNotPaused {
        require(input.trainingSteps > 0, "Must perform training steps");
        require(input.modelAccuracy > 0 && input.modelAccuracy <= 10000, "Invalid accuracy (1-10000 basis points)");
        require(input.zkProof.length > 0, "ZK proof required");
        require(input.attestationData.length > 0, "Attestation data required");
        require(!participantProfiles[msg.sender].blacklisted, "Participant blacklisted");

        ParticipantProfile storage profile = participantProfiles[msg.sender];
        if (profile.wallet == address(0)) {
            profile.wallet = msg.sender;
            profile.githubHandle = input.githubHandle;
            profile.joinedAt = block.timestamp;
            allParticipants.push(msg.sender);
            emit ParticipantProfileCreated(msg.sender, input.githubHandle, block.timestamp);
        } else if (bytes(input.githubHandle).length > 0) {
            profile.githubHandle = input.githubHandle;
        }

        bool isVerified = _verifyProofs(input, msg.sender);

        Contribution storage c = contributions[currentRound][msg.sender];
        c.participant = msg.sender;
        c.roundId = currentRound;
        c.trainingDataHash = input.trainingDataHash;
        c.trainingSteps = input.trainingSteps;
        c.modelAccuracy = input.modelAccuracy;
        c.zkProof = input.zkProof;
        c.attestationProof = input.attestationProof;
        c.verified = isVerified;
        c.timestamp = block.timestamp;
        c.infrastructureProvider = input.infrastructureProvider;
        c.isPrivacyPreserving = input.isPrivacyPreserving;

        roundParticipants[currentRound].push(msg.sender);
        federatedRounds[currentRound].totalContributors++;

        if (isVerified) {
            bytes32 attestationHash = keccak256(
                abi.encodePacked(msg.sender, currentRound, input.attestationProof, block.timestamp)
            );

            zkAttestations[attestationHash] = ZKAttestation({
                participant: msg.sender,
                roundId: currentRound,
                attestationHash: attestationHash,
                isValid: true,
                expiryTime: block.timestamp + 30 days,
                attestationType: input.infrastructureProvider
            });
        }

        emit ContributionSubmitted(
            currentRound,
            msg.sender,
            input.trainingSteps,
            input.modelAccuracy,
            input.infrastructureProvider
        );

        if (isVerified) {
            emit ZKProofVerified(msg.sender, currentRound, "LocalTraining");
        }
    }

    function _verifyProofs(
        ContributionInput calldata input,
        address participant
    ) internal view returns (bool) {
        uint256[] memory publicInputs = new uint256[](3);
        publicInputs[0] = input.trainingSteps;
        publicInputs[1] = input.modelAccuracy;
        publicInputs[2] = uint256(input.trainingDataHash);

        if (!zkVerifier.verifyProof(input.zkProof, publicInputs)) {
            return false;
        }
        return zkVerifier.verifyAttestationProof(
            input.attestationData,
            input.attestationProof,
            participant
        );
    }

    /**
     * @dev Anchor the post-round aggregated IPFS model hash and contribution Merkle root
     */
    function anchorRoundAggregation(
        uint256 roundId,
        bytes32 aggregatedModelHashIPFS,
        bytes32 merkleRoot
    ) external onlyOwner whenNotPaused {
        require(federatedRounds[roundId].startTime != 0, "Round does not exist");
        require(!federatedRounds[roundId].finalized, "Round already finalized");
        require(aggregatedModelHashIPFS != bytes32(0), "Aggregated model hash required");

        federatedRounds[roundId].modelHashIPFS = aggregatedModelHashIPFS;
        federatedRounds[roundId].merkleRoot = merkleRoot;

        emit RoundAggregationAnchored(roundId, aggregatedModelHashIPFS, merkleRoot);
    }

    /**
     * @dev Verify contributions via median-based Byzantine filtering and distribute UTC rewards
     */
    function verifyRoundContributions(
        uint256 roundId,
        uint256[] calldata accuracyThresholds
    ) external onlyOwner nonReentrant whenNotPaused {
        FederatedRound storage round = federatedRounds[roundId];
        require(!round.finalized, "Round already finalized");
        require(round.startTime != 0, "Round does not exist");
        require(block.timestamp > round.endTime, "Round still active");

        address[] storage participants = roundParticipants[roundId];
        if (participants.length == 0) {
            round.finalized = true;
            emit FederatedRoundFinalized(roundId, 0, round.modelHashIPFS);
            return;
        }

        uint256 verifiedCount = 0;
        for (uint256 i = 0; i < participants.length; i++) {
            if (contributions[roundId][participants[i]].verified) {
                verifiedCount++;
            }
        }
        if (verifiedCount == 0) {
            round.finalized = true;
            emit FederatedRoundFinalized(roundId, 0, round.modelHashIPFS);
            return;
        }

        (
            uint256 medianAccuracy,
            uint256 lowerBound,
            uint256 upperBound
        ) = _computeRoundAccuracyBounds(roundId, verifiedCount);

        require(
            accuracyThresholds.length == 0 || accuracyThresholds.length == 2,
            "accuracyThresholds must be empty or [lower,upper]"
        );
        if (accuracyThresholds.length == 2) {
            require(
                accuracyThresholds[0] == lowerBound && accuracyThresholds[1] == upperBound,
                "accuracyThresholds mismatch derived bounds"
            );
        }

        uint256 earlyCutoff = (verifiedCount + 3) / 4; // Ceiling of top 25% verified contributors
        uint256 verifiedSeen = 0;

        for (uint256 i = 0; i < participants.length; i++) {
            address participant = participants[i];
            if (!contributions[roundId][participant].verified) {
                continue;
            }

            _settleVerifiedContribution(
                roundId,
                participant,
                verifiedSeen,
                earlyCutoff,
                medianAccuracy,
                lowerBound,
                upperBound
            );
            verifiedSeen++;
        }

        round.finalized = true;

        emit FederatedRoundFinalized(
            roundId,
            round.totalRewardPool,
            round.modelHashIPFS
        );
    }

    function _computeRoundAccuracyBounds(
        uint256 roundId,
        uint256 verifiedCount
    ) internal view returns (uint256 medianAccuracy, uint256 lowerBound, uint256 upperBound) {
        address[] storage participants = roundParticipants[roundId];
        uint256[] memory accuracies = new uint256[](verifiedCount);
        uint256 accuracyIndex = 0;
        for (uint256 i = 0; i < participants.length; i++) {
            Contribution storage c = contributions[roundId][participants[i]];
            if (c.verified) {
                accuracies[accuracyIndex] = c.modelAccuracy;
                accuracyIndex++;
            }
        }

        medianAccuracy = _findMedian(accuracies);
        uint256 toleranceWindow = (medianAccuracy * 20) / 100; // ±20% tolerance
        lowerBound = medianAccuracy > toleranceWindow ? medianAccuracy - toleranceWindow : 0;
        upperBound = medianAccuracy + toleranceWindow;
        if (upperBound > 10000) {
            upperBound = 10000;
        }
    }

    function _settleVerifiedContribution(
        uint256 roundId,
        address participant,
        uint256 currentVerifiedRank,
        uint256 earlyCutoff,
        uint256 medianAccuracy,
        uint256 lowerBound,
        uint256 upperBound
    ) internal {
        Contribution storage contribution = contributions[roundId][participant];
        uint256 rewardPoolPerParticipant = rewardPolicy.baseRewardPerRound;
        uint256 accuracy = contribution.modelAccuracy;

        if ((accuracy < lowerBound) || (accuracy > upperBound)) {
            contribution.verified = false;
            uint256 targetSlash = (rewardPoolPerParticipant * rewardPolicy.byzantineAdversarialPenalty) / 1000;
            uint256 actualSlashed = utcToken.slashForByzantine(participant, targetSlash, roundId);
            emit ByzantineParticipantDetected(roundId, participant, actualSlashed);
            byzantineEvents.push(ByzantineDetection({
                roundId: roundId,
                maliciousParticipant: participant,
                evidence: keccak256(abi.encodePacked(roundId, participant, accuracy, medianAccuracy)),
                slashAmount: actualSlashed,
                confirmed: true
            }));
            return;
        }

        ParticipantProfile storage profile = participantProfiles[participant];
        profile.totalContributions++;
        profile.roundsParticipated++;

        uint256 rewardAmount = rewardPoolPerParticipant;
        if (accuracy > 9000) {
            rewardAmount += rewardPolicy.accuracyBonus;
        }
        if (contribution.isPrivacyPreserving) {
            rewardAmount += rewardPolicy.privacyBudgetBonus;
        }
        if (currentVerifiedRank < earlyCutoff) {
            rewardAmount += rewardPolicy.earlyParticipationBonus;
        }

        contribution.rewardAmount = rewardAmount;
        federatedRounds[roundId].totalRewardPool += rewardAmount;

        utcToken.mintForContribution(
            participant,
            rewardAmount,
            "FederatedLearning",
            roundId
        );

        profile.totalRewardsEarned += rewardAmount;

        emit ContributionVerified(
            roundId,
            participant,
            true,
            contribution.attestationProof,
            rewardAmount
        );
    }

    // ============================================================================
    // GOVERNANCE & SECURITY CONTROLS
    // ============================================================================

    function setZKVerifier(address _newVerifier) external onlyOwner {
        require(_newVerifier != address(0), "Invalid ZK verifier address");
        address prev = address(zkVerifier);
        zkVerifier = IZKVerifier(_newVerifier);
        emit ZKVerifierUpdated(prev, _newVerifier);
    }

    function updateRewardPolicy(RewardPolicy calldata _newPolicy) external onlyOwner {
        require(_newPolicy.baseRewardPerRound > 0, "Base reward must be positive");
        rewardPolicy = _newPolicy;
    }

    function setParticipantBlacklist(address participant, bool blacklisted) external onlyOwner {
        require(participant != address(0), "Invalid participant");
        participantProfiles[participant].blacklisted = blacklisted;
        emit ParticipantBlacklistUpdated(participant, blacklisted);
    }

    function withdrawGasSponsorship(address payable recipient, uint256 amount) external onlyOwner nonReentrant {
        require(recipient != address(0), "Invalid recipient");
        require(amount <= address(this).balance, "Insufficient ETH balance");
        (bool ok, ) = recipient.call{value: amount}("");
        require(ok, "ETH transfer failed");
        emit GasSponsorshipWithdrawn(recipient, amount);
    }

    // ============================================================================
    // GLOBAL CONTRIBUTOR REGISTRY (ATTRIBUTION)
    // ============================================================================

    function registerGlobalContributor(
        string memory name,
        string memory organization,
        string memory contribution,
        string memory url,
        bool isHuman,
        bool isAI,
        bool isOrganization
    ) public onlyOwner {
        require(bytes(name).length > 0, "Name required");
        require(bytes(contribution).length > 0, "Contribution description required");

        globalContributors.push(Contributor({
            name: name,
            organization: organization,
            contribution: contribution,
            url: url,
            isHuman: isHuman,
            isAI: isAI,
            isOrganization: isOrganization
        }));

        emit GlobalContributorRegistered(name, organization, contribution);
    }

    function _registerCoreContributors() internal {
        // PRIMARY ARCHITECT
        registerGlobalContributor(
            "Izzuddin Stonewall Slaton",
            "Izzianity27 LLC",
            "Co-architect, Nine Pillars philosophy, covenant design, spiritual + technical fusion",
            "https://github.com/2298741867",
            true,
            false,
            false
        );

        // AI COLLABORATOR
        registerGlobalContributor(
            "Gemini",
            "Google",
            "AI Collaborator: architectural co-design, protocol validation, and code synthesis",
            "https://gemini.google.com",
            false,
            true,
            false
        );

        registerGlobalContributor(
            "Google Research - Federated Learning",
            "Google",
            "Federated Learning algorithms (FedAvg), privacy-preserving ML, distributed training",
            "https://github.com/google-research/federated",
            false,
            false,
            true
        );

        registerGlobalContributor(
            "DeepMind",
            "Alphabet Inc.",
            "Multi-agent coordination, distributed learning patterns, AGI safety research",
            "https://deepmind.google",
            false,
            true,
            true
        );

        registerGlobalContributor(
            "Meta AI Research",
            "Meta Platforms",
            "Distributed training infrastructure, scalable FL systems, optimization techniques",
            "https://ai.facebook.com",
            false,
            true,
            true
        );

        // CRYPTOGRAPHY & PRIVACY
        registerGlobalContributor(
            "Stanford Privacy-Enhancing Technologies Lab",
            "Stanford University",
            "Zero-knowledge cryptography foundations, privacy proofs, security models",
            "https://crypto.stanford.edu",
            false,
            false,
            true
        );

        registerGlobalContributor(
            "0xParc & PSE - Circom & ZK Tools",
            "Ethereum Foundation",
            "Zero-knowledge circuit compiler, ZK-SNARK tooling, privacy circuits",
            "https://github.com/iden3/circom",
            false,
            false,
            true
        );

        registerGlobalContributor(
            "ZoKrates Team",
            "ZoKrates Contributors",
            "Zk-SNARK framework, privacy proofs, smart contract integration",
            "https://github.com/Zokrates/ZoKrates",
            false,
            false,
            true
        );

        registerGlobalContributor(
            "Zcash Foundation",
            "Zcash Community",
            "Selective disclosure, shielded pools, privacy protocol design",
            "https://z.cash",
            false,
            false,
            true
        );

        // BLOCKCHAIN & INFRASTRUCTURE
        registerGlobalContributor(
            "Vitalik Buterin & Ethereum Core Team",
            "Ethereum Foundation",
            "Smart contract design patterns, security standards, EVM implementation",
            "https://ethereum.org",
            true,
            false,
            true
        );

        registerGlobalContributor(
            "Polygon (Matic) Team",
            "Polygon",
            "Layer 2 scaling, sidechain optimization, multi-cloud deployment",
            "https://polygon.technology",
            false,
            false,
            true
        );

        registerGlobalContributor(
            "Juan Benet & Protocol Labs (IPFS/Filecoin)",
            "Protocol Labs",
            "Distributed storage, IPFS model versioning, decentralized infrastructure",
            "https://ipfs.io",
            true,
            false,
            true
        );

        registerGlobalContributor(
            "OpenZeppelin",
            "OpenZeppelin",
            "Battle-tested smart contract libraries, security audits, ERC standards",
            "https://openzeppelin.com",
            false,
            false,
            true
        );

        // GLOBAL DEVELOPMENT COMMUNITY
        registerGlobalContributor(
            "Global Open-Source Developer Community",
            "Worldwide",
            "Continuous contribution to protocols, tools, standards, and implementations",
            "https://github.com",
            true,
            false,
            true
        );

        registerGlobalContributor(
            "Neurodivergent & Neurodiverse Innovators",
            "Global Community",
            "Alternative thinking patterns, unique problem-solving approaches, inclusive design",
            "https://neurodiversity.com",
            true,
            false,
            false
        );

        registerGlobalContributor(
            "Global South Developers & Marginalized Communities",
            "Worldwide",
            "Ensuring equitable technology access, localized solutions, amplifying marginalized voices",
            "https://github.com",
            true,
            false,
            false
        );

        registerGlobalContributor(
            "Indigenous Knowledge Keepers & Spiritual Traditions",
            "Global",
            "Wisdom foundations for ethics, sustainability, and consciousness in technology",
            "",
            true,
            false,
            false
        );
    }

    function getAllContributors() external view returns (Contributor[] memory) {
        return globalContributors;
    }

    function getContributorCount() external view returns (uint256) {
        return globalContributors.length;
    }

    // ============================================================================
    // UTILITY FUNCTIONS
    // ============================================================================

    function _findMedian(uint256[] memory values) internal pure returns (uint256) {
        require(values.length > 0, "Empty array");
        _quickSort(values, 0, int256(values.length - 1));

        if (values.length % 2 == 0) {
            return (values[values.length / 2 - 1] + values[values.length / 2]) / 2;
        } else {
            return values[values.length / 2];
        }
    }

    function _quickSort(uint256[] memory arr, int256 left, int256 right) internal pure {
        int256 i = left;
        int256 j = right;
        if (i >= j) {
            return;
        }

        uint256 pivot = arr[uint256(left + (right - left) / 2)];
        while (i <= j) {
            while (arr[uint256(i)] < pivot) {
                i++;
            }
            while (arr[uint256(j)] > pivot) {
                j--;
            }
            if (i <= j) {
                (arr[uint256(i)], arr[uint256(j)]) = (arr[uint256(j)], arr[uint256(i)]);
                i++;
                j--;
            }
        }

        if (left < j) {
            _quickSort(arr, left, j);
        }
        if (i < right) {
            _quickSort(arr, i, right);
        }
    }

    function getRoundInfo(uint256 roundId) external view returns (FederatedRound memory) {
        require(federatedRounds[roundId].startTime != 0, "Round does not exist");
        return federatedRounds[roundId];
    }

    function getContribution(uint256 roundId, address participant) external view returns (Contribution memory) {
        return contributions[roundId][participant];
    }

    function getParticipantProfile(address participant) external view returns (ParticipantProfile memory) {
        return participantProfiles[participant];
    }

    function getRoundParticipants(uint256 roundId) external view returns (address[] memory) {
        return roundParticipants[roundId];
    }

    function getTotalParticipants() external view returns (uint256) {
        return allParticipants.length;
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function getCovenantMetadata() external pure returns (
        string memory name,
        string memory coArchitect,
        string memory aiCollaborator,
        string memory philosophy,
        uint256 created
    ) {
        return (
            COVENANT_NAME,
            CO_ARCHITECT_PRIMARY,
            AI_COLLABORATOR,
            PHILOSOPHY,
            COVENANT_CREATED
        );
    }

    receive() external payable {}
}
