// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IEpochScoreRoot, IRloToken, RloTransfer} from "./RialFiTypes.sol";

/// @title DisputeModule (spec §6.6)
/// @notice Optimistic appeals/challenges inside the 48h epoch challenge window, bonded in $RLO
///         (blueprint: `dispute_bond`). Open disputes block epoch finalization.
contract DisputeModule is AccessControl, ReentrancyGuard {
    using RloTransfer for IRloToken;

    bytes32 public constant RESOLVER_ROLE = keccak256("RESOLVER_ROLE");
    uint64 public constant RESOLUTION_TIMEOUT = 72 hours;

    enum Status {
        NONE,
        OPEN,
        UPHELD,
        REJECTED,
        EXPIRED
    }

    struct Dispute {
        uint32 epochId;
        bytes32 submissionHash;
        address challenger;
        uint256 bondAmount;
        uint8 reasonCode; // 1 MISSCORED_AI, 2 PLAGIARISM, 3 BOT_ENGAGEMENT, 4 FACTUAL_ERROR
        string evidenceCid;
        uint64 openedAt;
        Status status;
        bytes32 panelAttestationHash;
    }

    IRloToken public immutable rlo;
    IEpochScoreRoot public immutable scoreRoot;
    address public treasury;
    uint256 public minBondAmount;
    uint16 public upheldBonusBps = 5000; // bonus = bond * 50%, paid from the incentive pool if funded
    uint16 public rejectedToPoolBps = 5000; // share of a slashed bond kept to fund future upheld challengers
    uint256 public incentivePool;
    uint64 public nextDisputeId = 1;

    mapping(uint64 => Dispute) public disputes;

    error BondTooLow();
    error InvalidReason();
    error NotOpen();
    error NotExpired();
    error BadBps();

    event DisputeOpened(
        uint64 indexed disputeId, uint32 indexed epochId, bytes32 indexed submissionHash, address challenger, uint256 bond
    );
    event DisputeResolved(uint64 indexed disputeId, uint32 indexed epochId, bool upheld, bytes32 amendedRoot);
    event DisputeExpired(uint64 indexed disputeId, uint32 indexed epochId);

    constructor(address admin, IRloToken rlo_, IEpochScoreRoot root_, address treasury_, uint256 minBond) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RESOLVER_ROLE, admin);
        rlo = rlo_;
        scoreRoot = root_;
        treasury = treasury_;
        minBondAmount = minBond;
    }

    function setParams(uint256 minBond, uint16 bonusBps, uint16 poolBps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (bonusBps > 10_000 || poolBps > 10_000) revert BadBps();
        minBondAmount = minBond;
        upheldBonusBps = bonusBps;
        rejectedToPoolBps = poolBps;
    }

    function openDispute(
        uint32 epochId,
        bytes32 submissionHash,
        uint8 reasonCode,
        string calldata evidenceCid,
        uint256 bondAmount
    ) public nonReentrant returns (uint64 disputeId) {
        if (bondAmount < minBondAmount) revert BondTooLow();
        if (reasonCode == 0 || reasonCode > 4) revert InvalidReason();
        scoreRoot.onDisputeOpened(epochId); // reverts outside the 48h window
        rlo.pull(msg.sender, address(this), bondAmount);
        disputeId = nextDisputeId++;
        disputes[disputeId] = Dispute({
            epochId: epochId,
            submissionHash: submissionHash,
            challenger: msg.sender,
            bondAmount: bondAmount,
            reasonCode: reasonCode,
            evidenceCid: evidenceCid,
            openedAt: uint64(block.timestamp),
            status: Status.OPEN,
            panelAttestationHash: bytes32(0)
        });
        emit DisputeOpened(disputeId, epochId, submissionHash, msg.sender, bondAmount);
    }

    function openDisputeWithPermit(
        uint32 epochId,
        bytes32 submissionHash,
        uint8 reasonCode,
        string calldata evidenceCid,
        uint256 bondAmount,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external returns (uint64) {
        // tolerate a front-run permit: the transferFrom below still enforces allowance
        try rlo.permit(msg.sender, address(this), bondAmount, deadline, v, r, s) {} catch {}
        return openDispute(epochId, submissionHash, reasonCode, evidenceCid, bondAmount);
    }

    /// @notice Called by the escalation committee (5-model TEE panel / council multisig).
    function resolveDispute(
        uint64 disputeId,
        bool upheld,
        bytes32 amendedMerkleRoot,
        string calldata amendedCid,
        bytes calldata panelAttestation
    ) external onlyRole(RESOLVER_ROLE) nonReentrant {
        Dispute storage d = disputes[disputeId];
        if (d.status != Status.OPEN) revert NotOpen();
        d.panelAttestationHash = keccak256(panelAttestation);

        if (upheld) {
            d.status = Status.UPHELD;
            uint256 bonus = (d.bondAmount * upheldBonusBps) / 10_000;
            if (bonus > incentivePool) bonus = incentivePool;
            incentivePool -= bonus;
            if (amendedMerkleRoot != bytes32(0)) {
                scoreRoot.updateEpochRootAfterDispute(d.epochId, amendedMerkleRoot, amendedCid);
            }
            scoreRoot.onDisputeClosed(d.epochId);
            rlo.send(d.challenger, d.bondAmount + bonus);
        } else {
            d.status = Status.REJECTED;
            uint256 toPool = (d.bondAmount * rejectedToPoolBps) / 10_000;
            incentivePool += toPool;
            scoreRoot.onDisputeClosed(d.epochId);
            rlo.send(treasury, d.bondAmount - toPool);
        }
        emit DisputeResolved(disputeId, d.epochId, upheld, amendedMerkleRoot);
    }

    /// @notice Liveness guard: if the committee does not resolve within 72h the bond is returned and the epoch unblocked.
    function expireStaleDispute(uint64 disputeId) external nonReentrant {
        Dispute storage d = disputes[disputeId];
        if (d.status != Status.OPEN) revert NotOpen();
        if (block.timestamp < d.openedAt + RESOLUTION_TIMEOUT) revert NotExpired();
        d.status = Status.EXPIRED;
        scoreRoot.onDisputeClosed(d.epochId);
        rlo.send(d.challenger, d.bondAmount);
        emit DisputeExpired(disputeId, d.epochId);
    }
}
