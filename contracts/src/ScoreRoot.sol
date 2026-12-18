// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {LeafData, LeafLib} from "./RialFiTypes.sol";

/// @title ScoreRoot (spec §6.2)
/// @notice Optimistic Merkle roots of the all-time creator standings. The scorer publishes a snapshot at each
///         leaderboard sync; each one opens its own 48h challenge window and `finalize` is permissionless after it.
///         Snapshots are keyed by their root and ordered by `asOf`, the time the standings were taken.
contract ScoreRoot is AccessControl {
    using LeafLib for LeafData;

    bytes32 public constant SCORER_ATTESTOR = keccak256("SCORER_ATTESTOR");
    bytes32 public constant DISPUTE_MODULE_ROLE = keccak256("DISPUTE_MODULE_ROLE");
    uint64 public constant CHALLENGE_WINDOW = 48 hours;

    enum Status {
        NONE,
        PROPOSED,
        CHALLENGED,
        FINALIZED,
        VOIDED
    }

    struct Snapshot {
        string ipfsCid;
        uint64 asOf;
        uint64 proposedAt;
        uint64 finalizedAt;
        Status status;
        uint32 totalCreators;
        uint64 pRef95;
        uint32 openDisputes;
    }

    mapping(bytes32 => Snapshot) public snapshots;
    uint64 public latestProposedAsOf;
    bytes32 public latestFinalizedRoot;
    uint64 public latestFinalizedAsOf;

    error InvalidRoot();
    error InvalidStatus();
    error SnapshotOutOfOrder();
    error ChallengeWindowOpen();
    error ChallengeWindowClosed();
    error DisputesOpen();

    event SnapshotProposed(bytes32 indexed root, uint64 asOf, string ipfsCid, uint64 challengeDeadline);
    event SnapshotFinalized(bytes32 indexed root, uint64 asOf, uint64 finalizedAt);
    event SnapshotVoided(bytes32 indexed root, uint64 asOf);

    constructor(address admin, address scorer) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(SCORER_ATTESTOR, scorer);
    }

    function propose(bytes32 root, string calldata ipfsCid, uint64 asOf, uint32 totalCreators, uint64 pRef95)
        external
        onlyRole(SCORER_ATTESTOR)
    {
        if (root == bytes32(0)) revert InvalidRoot();
        if (snapshots[root].status != Status.NONE) revert InvalidStatus();
        if (asOf <= latestProposedAsOf || asOf > block.timestamp) revert SnapshotOutOfOrder();
        latestProposedAsOf = asOf;
        snapshots[root] = Snapshot({
            ipfsCid: ipfsCid,
            asOf: asOf,
            proposedAt: uint64(block.timestamp),
            finalizedAt: 0,
            status: Status.PROPOSED,
            totalCreators: totalCreators,
            pRef95: pRef95,
            openDisputes: 0
        });
        emit SnapshotProposed(root, asOf, ipfsCid, uint64(block.timestamp) + CHALLENGE_WINDOW);
    }

    function challengeDeadline(bytes32 root) public view returns (uint64) {
        return snapshots[root].proposedAt + CHALLENGE_WINDOW;
    }

    function isInChallengeWindow(bytes32 root) public view returns (bool) {
        Status s = snapshots[root].status;
        return (s == Status.PROPOSED || s == Status.CHALLENGED) && block.timestamp < challengeDeadline(root);
    }

    /// @notice Permissionless; a keeper (or a Rialo Reactive Transaction) fires it once the window has passed.
    function finalize(bytes32 root) external {
        Snapshot storage s = snapshots[root];
        if (s.status == Status.CHALLENGED || s.openDisputes > 0) revert DisputesOpen();
        if (s.status != Status.PROPOSED) revert InvalidStatus();
        if (block.timestamp < challengeDeadline(root)) revert ChallengeWindowOpen();
        s.status = Status.FINALIZED;
        s.finalizedAt = uint64(block.timestamp);
        if (s.asOf > latestFinalizedAsOf) {
            latestFinalizedAsOf = s.asOf;
            latestFinalizedRoot = root;
        }
        emit SnapshotFinalized(root, s.asOf, s.finalizedAt);
    }

    function onDisputeOpened(bytes32 root) external onlyRole(DISPUTE_MODULE_ROLE) {
        if (!isInChallengeWindow(root)) revert ChallengeWindowClosed();
        Snapshot storage s = snapshots[root];
        s.openDisputes += 1;
        s.status = Status.CHALLENGED;
    }

    /// @notice An upheld dispute voids the snapshot for good; the next sync publishes corrected standings.
    function onDisputeClosed(bytes32 root, bool voidRoot) external onlyRole(DISPUTE_MODULE_ROLE) {
        Snapshot storage s = snapshots[root];
        if (s.status != Status.CHALLENGED && s.status != Status.VOIDED) revert InvalidStatus();
        s.openDisputes -= 1;
        if (voidRoot && s.status != Status.VOIDED) {
            s.status = Status.VOIDED;
            emit SnapshotVoided(root, s.asOf);
        } else if (s.status == Status.CHALLENGED && s.openDisputes == 0) {
            s.status = Status.PROPOSED;
        }
    }

    function verifyLeaf(bytes32 root, LeafData calldata data, bytes32[] calldata proof) external view returns (bool) {
        Snapshot storage s = snapshots[root];
        if (s.status == Status.NONE || s.status == Status.VOIDED) return false;
        if (data.asOf != s.asOf) return false;
        return MerkleProof.verifyCalldata(proof, root, data.hash());
    }

    function isFinalized(bytes32 root) external view returns (bool) {
        return snapshots[root].status == Status.FINALIZED;
    }

    function openDisputes(bytes32 root) external view returns (uint32) {
        return snapshots[root].openDisputes;
    }
}
