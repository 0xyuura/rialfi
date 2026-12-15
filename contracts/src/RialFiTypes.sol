// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Shared epoch leaf format (spec §6.2). Must match packages/core/src/merkle.ts `leafHash`.
struct LeafData {
    uint32 epochId;
    address creator;
    uint16 repTotal;
    uint16 repSocial;
    uint16 repOnchain;
    uint16 repTrust;
    uint8 tier;
    uint32 mindshareBps; // 1e6 = 100%
    uint256 epochPointsScaled; // points * 1e6
}

library LeafLib {
    function hash(LeafData calldata l) internal pure returns (bytes32) {
        return keccak256(
            abi.encode(
                l.epochId,
                l.creator,
                l.repTotal,
                l.repSocial,
                l.repOnchain,
                l.repTrust,
                l.tier,
                l.mindshareBps,
                l.epochPointsScaled
            )
        );
    }
}

/// @notice Minimal surface of RloToken used by the escrow-style contracts.
interface IRloToken {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function burn(uint256 amount) external;
    function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external;
    function balanceOf(address account) external view returns (uint256);
}

interface IEpochScoreRoot {
    function verifyLeaf(uint32 epochId, LeafData calldata data, bytes32[] calldata proof) external view returns (bool);
    function isFinalized(uint32 epochId) external view returns (bool);
    function latestFinalizedEpoch() external view returns (uint32);
    function isInChallengeWindow(uint32 epochId) external view returns (bool);
    function onDisputeOpened(uint32 epochId) external;
    function onDisputeClosed(uint32 epochId) external;
    function updateEpochRootAfterDispute(uint32 epochId, bytes32 newMerkleRoot, string calldata newIpfsCid) external;
}

struct PassportData {
    uint32 lastEpochId;
    uint16 repTotal;
    uint16 repSocial;
    uint16 repOnchain;
    uint16 repTrust;
    uint8 tier;
    uint8 peakTier;
    uint64 updatedAt;
}

interface IReputationPassport {
    function getPassport(address creator) external view returns (PassportData memory);
}

interface IAccessGate {
    function hasAccess(uint64 gateId, address user) external view returns (bool);
    function gateOwner(uint64 gateId) external view returns (address);
}

interface IDailyCheckIn {
    function checkedInBoostedToday(address user, uint32 utcDay) external view returns (bool);
    function today() external view returns (uint32);
}

/// @notice Checked $RLO transfers (RloToken reverts on failure, but never trust a bare bool).
library RloTransfer {
    error RloTransferFailed();

    function send(IRloToken t, address to, uint256 amount) internal {
        if (amount == 0) return;
        if (!t.transfer(to, amount)) revert RloTransferFailed();
    }

    function pull(IRloToken t, address from, address to, uint256 amount) internal {
        if (amount == 0) return;
        if (!t.transferFrom(from, to, amount)) revert RloTransferFailed();
    }
}
