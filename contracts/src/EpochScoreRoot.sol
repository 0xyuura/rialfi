// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {LeafData, LeafLib} from "./RialFiTypes.sol";

/// @title EpochScoreRoot (spec §6.2)
/// @notice Optimistic per-epoch Merkle root with a 48h challenge window. `finalizeEpoch` is permissionless so a
///         Rialo Reactive Transaction (or any keeper) can fire it at proposedAt + 48h.
contract EpochScoreRoot is AccessControl {
    using LeafLib for LeafData;

    bytes32 public constant SCORER_ATTESTOR = keccak256("SCORER_ATTESTOR");
    bytes32 public constant DISPUTE_MODULE_ROLE = keccak256("DISPUTE_MODULE_ROLE");
    uint64 public constant CHALLENGE_WINDOW = 48 hours;

    enum Status {
        NONE,
        PROPOSED,
        CHALLENGED,
        FINALIZED
    }

    struct EpochRecord {
        bytes32 merkleRoot;
        string ipfsCid;
        uint64 proposedAt;
        uint64 finalizedAt;
        Status status;
        uint32 totalCreators;
        uint64 pRef95;
        uint32 openDisputes;
    }

    mapping(uint32 => EpochRecord) public epochs;
    uint32 public latestFinalizedEpoch;

    error InvalidStatus();
    error ChallengeWindowOpen();
    error ChallengeWindowClosed();
    error DisputesOpen();
    error EpochOutOfOrder();

    event EpochRootProposed(uint32 indexed epochId, bytes32 merkleRoot, string ipfsCid, uint64 challengeDeadline);
    event EpochFinalized(uint32 indexed epochId, bytes32 merkleRoot, uint64 finalizedAt);
    event EpochRootAmended(uint32 indexed epochId, bytes32 oldRoot, bytes32 newRoot);

    constructor(address admin, address scorer) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(SCORER_ATTESTOR, scorer);
    }

    function proposeEpochRoot(
        uint32 epochId,
        bytes32 merkleRoot,
        string calldata ipfsCid,
        uint32 totalCreators,
        uint64 pRef95
    ) external onlyRole(SCORER_ATTESTOR) {
        if (epochs[epochId].status != Status.NONE) revert InvalidStatus();
        if (epochId <= latestFinalizedEpoch && latestFinalizedEpoch != 0) revert EpochOutOfOrder();
        epochs[epochId] = EpochRecord({
            merkleRoot: merkleRoot,
            ipfsCid: ipfsCid,
            proposedAt: uint64(block.timestamp),
            finalizedAt: 0,
            status: Status.PROPOSED,
            totalCreators: totalCreators,
            pRef95: pRef95,
            openDisputes: 0
        });
        emit EpochRootProposed(epochId, merkleRoot, ipfsCid, uint64(block.timestamp) + CHALLENGE_WINDOW);
    }

    function challengeDeadline(uint32 epochId) public view returns (uint64) {
        return epochs[epochId].proposedAt + CHALLENGE_WINDOW;
    }

    function isInChallengeWindow(uint32 epochId) public view returns (bool) {
        Status s = epochs[epochId].status;
        return (s == Status.PROPOSED || s == Status.CHALLENGED) && block.timestamp < challengeDeadline(epochId);
    }

    /// @notice Permissionless; intended trigger is a Rialo Reactive Transaction scheduled at the deadline.
    function finalizeEpoch(uint32 epochId) external {
        EpochRecord storage e = epochs[epochId];
        if (e.status == Status.CHALLENGED || e.openDisputes > 0) revert DisputesOpen();
        if (e.status != Status.PROPOSED) revert InvalidStatus();
        if (block.timestamp < challengeDeadline(epochId)) revert ChallengeWindowOpen();
        e.status = Status.FINALIZED;
        e.finalizedAt = uint64(block.timestamp);
        if (epochId > latestFinalizedEpoch) latestFinalizedEpoch = epochId;
        emit EpochFinalized(epochId, e.merkleRoot, e.finalizedAt);
    }

    function onDisputeOpened(uint32 epochId) external onlyRole(DISPUTE_MODULE_ROLE) {
        if (!isInChallengeWindow(epochId)) revert ChallengeWindowClosed();
        EpochRecord storage e = epochs[epochId];
        e.openDisputes += 1;
        e.status = Status.CHALLENGED;
    }

    function onDisputeClosed(uint32 epochId) external onlyRole(DISPUTE_MODULE_ROLE) {
        EpochRecord storage e = epochs[epochId];
        if (e.status != Status.CHALLENGED) revert InvalidStatus();
        e.openDisputes -= 1;
        if (e.openDisputes == 0) e.status = Status.PROPOSED;
    }

    function updateEpochRootAfterDispute(uint32 epochId, bytes32 newMerkleRoot, string calldata newIpfsCid)
        external
        onlyRole(DISPUTE_MODULE_ROLE)
    {
        EpochRecord storage e = epochs[epochId];
        if (e.status != Status.CHALLENGED) revert InvalidStatus();
        bytes32 old = e.merkleRoot;
        e.merkleRoot = newMerkleRoot;
        e.ipfsCid = newIpfsCid;
        emit EpochRootAmended(epochId, old, newMerkleRoot);
    }

    function verifyLeaf(uint32 epochId, LeafData calldata data, bytes32[] calldata proof) external view returns (bool) {
        if (data.epochId != epochId) return false;
        bytes32 root = epochs[epochId].merkleRoot;
        if (root == bytes32(0)) return false;
        return MerkleProof.verifyCalldata(proof, root, data.hash());
    }

    function isFinalized(uint32 epochId) external view returns (bool) {
        return epochs[epochId].status == Status.FINALIZED;
    }

    function openDisputes(uint32 epochId) external view returns (uint32) {
        return epochs[epochId].openDisputes;
    }
}
