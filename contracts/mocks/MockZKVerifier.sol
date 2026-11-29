// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)
pragma solidity ^0.8.20;

import "../FederatedRewardsV2.sol";

contract MockZKVerifier is IZKVerifier {
    bool public defaultProofResult = true;
    bool public defaultAttestationResult = true;

    mapping(address => bool) public forceInvalidAttestation;
    mapping(bytes32 => bool) public forceInvalidProofHash;

    function setDefaults(bool proofOk, bool attestationOk) external {
        defaultProofResult = proofOk;
        defaultAttestationResult = attestationOk;
    }

    function setInvalidParticipantAttestation(address participant, bool invalid) external {
        forceInvalidAttestation[participant] = invalid;
    }

    function setInvalidProof(bytes calldata proof, bool invalid) external {
        forceInvalidProofHash[keccak256(proof)] = invalid;
    }

    function verifyProof(
        bytes calldata proof,
        uint256[] calldata publicInputs
    ) external view override returns (bool) {
        if (publicInputs.length != 3 || proof.length == 0) {
            return false;
        }
        if (forceInvalidProofHash[keccak256(proof)]) {
            return false;
        }
        return defaultProofResult;
    }

    function verifyAttestationProof(
        bytes calldata proof,
        bytes32 dataHash,
        address participant
    ) external view override returns (bool) {
        if (proof.length == 0 || dataHash == bytes32(0)) {
            return false;
        }
        if (forceInvalidAttestation[participant]) {
            return false;
        }
        return defaultAttestationResult;
    }
}
