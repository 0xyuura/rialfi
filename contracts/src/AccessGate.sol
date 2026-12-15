// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IEpochScoreRoot, IReputationPassport, LeafData, PassportData} from "./RialFiTypes.sol";

/// @title AccessGate (spec §6.5)
/// @notice Reputation-gated allowlist / beta / governance spots that any Rialo dApp can query with `hasAccess`.
contract AccessGate {
    struct GateConfig {
        uint8 minTier;
        uint16 minRepScore;
        uint32 minMindshareBps; // >0 requires the proof variant
        uint32 requiredEpochId; // 0 = any finalized epoch
        uint32 maxFreshnessEpochs; // 0 = no freshness requirement
        uint32 maxSpots; // 0 = unlimited
        bool active;
    }

    struct Gate {
        address owner;
        GateConfig cfg;
        uint32 usedSpots;
    }

    IReputationPassport public immutable passport;
    IEpochScoreRoot public immutable scoreRoot;
    uint64 public nextGateId = 1;

    mapping(uint64 => Gate) internal _gates;
    mapping(uint64 => mapping(address => bool)) public accessGranted;

    error NotGateOwner();
    error GateInactive();
    error AlreadyGranted();
    error NoSpotsLeft();
    error NoPassport();
    error TierTooLow();
    error ScoreTooLow();
    error PassportStale();
    error ProofRequired();
    error InvalidProof();
    error MindshareTooLow();
    error WrongEpoch();

    event GateCreated(uint64 indexed gateId, address indexed owner, uint8 minTier, uint16 minRepScore, uint32 maxSpots);
    event AccessGranted(uint64 indexed gateId, address indexed user, uint32 verifiedEpochId, uint8 tier);
    event GateStatusUpdated(uint64 indexed gateId, bool active);

    constructor(IReputationPassport passport_, IEpochScoreRoot root_) {
        passport = passport_;
        scoreRoot = root_;
    }

    function createGate(GateConfig calldata cfg) external returns (uint64 gateId) {
        gateId = nextGateId++;
        _gates[gateId] = Gate({owner: msg.sender, cfg: cfg, usedSpots: 0});
        emit GateCreated(gateId, msg.sender, cfg.minTier, cfg.minRepScore, cfg.maxSpots);
    }

    function updateGate(uint64 gateId, GateConfig calldata cfg) external {
        Gate storage g = _gates[gateId];
        if (g.owner != msg.sender) revert NotGateOwner();
        if (cfg.maxSpots != 0 && cfg.maxSpots < g.usedSpots) revert NoSpotsLeft();
        bool statusChanged = g.cfg.active != cfg.active;
        g.cfg = cfg;
        if (statusChanged) emit GateStatusUpdated(gateId, cfg.active);
    }

    function setGateActive(uint64 gateId, bool active) external {
        Gate storage g = _gates[gateId];
        if (g.owner != msg.sender) revert NotGateOwner();
        g.cfg.active = active;
        emit GateStatusUpdated(gateId, active);
    }

    function claimAccessSpot(uint64 gateId) external {
        Gate storage g = _gates[gateId];
        if (g.cfg.minMindshareBps > 0 || g.cfg.requiredEpochId > 0) revert ProofRequired();
        PassportData memory p = _checkPassport(g, msg.sender);
        _grant(gateId, g, msg.sender, p.lastEpochId, p.tier);
    }

    /// @notice Variant for gates that also require a mindshare level in a specific finalized epoch.
    function claimAccessSpotWithProof(uint64 gateId, LeafData calldata leaf, bytes32[] calldata proof) external {
        Gate storage g = _gates[gateId];
        if (leaf.creator != msg.sender) revert InvalidProof();
        if (g.cfg.requiredEpochId != 0 && leaf.epochId != g.cfg.requiredEpochId) revert WrongEpoch();
        if (!scoreRoot.isFinalized(leaf.epochId) || !scoreRoot.verifyLeaf(leaf.epochId, leaf, proof)) {
            revert InvalidProof();
        }
        if (leaf.mindshareBps < g.cfg.minMindshareBps) revert MindshareTooLow();
        PassportData memory p = _checkPassport(g, msg.sender);
        _grant(gateId, g, msg.sender, leaf.epochId, p.tier);
    }

    function _checkPassport(Gate storage g, address user) internal view returns (PassportData memory p) {
        if (g.owner == address(0) || !g.cfg.active) revert GateInactive();
        p = passport.getPassport(user);
        if (p.updatedAt == 0) revert NoPassport();
        if (p.tier < g.cfg.minTier) revert TierTooLow();
        if (p.repTotal < g.cfg.minRepScore) revert ScoreTooLow();
        if (g.cfg.maxFreshnessEpochs > 0 && scoreRoot.latestFinalizedEpoch() - p.lastEpochId > g.cfg.maxFreshnessEpochs)
        {
            revert PassportStale();
        }
    }

    function _grant(uint64 gateId, Gate storage g, address user, uint32 epochId, uint8 tier) internal {
        if (accessGranted[gateId][user]) revert AlreadyGranted();
        if (g.cfg.maxSpots != 0 && g.usedSpots >= g.cfg.maxSpots) revert NoSpotsLeft();
        g.usedSpots += 1;
        accessGranted[gateId][user] = true;
        emit AccessGranted(gateId, user, epochId, tier);
    }

    function hasAccess(uint64 gateId, address user) external view returns (bool) {
        return accessGranted[gateId][user];
    }

    function gateOwner(uint64 gateId) external view returns (address) {
        return _gates[gateId].owner;
    }

    function getGate(uint64 gateId) external view returns (Gate memory) {
        return _gates[gateId];
    }
}
