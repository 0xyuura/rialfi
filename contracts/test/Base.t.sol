// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {RloToken} from "../src/RloToken.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ScoreRoot} from "../src/ScoreRoot.sol";
import {ReputationPassport} from "../src/ReputationPassport.sol";
import {AccessGate} from "../src/AccessGate.sol";
import {CampaignVault} from "../src/CampaignVault.sol";
import {DisputeModule} from "../src/DisputeModule.sol";
import {DailyCheckIn} from "../src/DailyCheckIn.sol";
import {SubmissionFeeEscrow} from "../src/SubmissionFeeEscrow.sol";
import {IRloToken, IScoreRoot, IReputationPassport, IAccessGate, IDailyCheckIn, LeafData} from "../src/RialFiTypes.sol";

abstract contract RialFiBase is Test {
    uint256 constant ONE = 1e18;

    address admin = makeAddr("admin");
    address treasury = makeAddr("treasury");
    address pool = makeAddr("pool");
    address scorer;
    uint256 scorerKey;
    address tee;
    uint256 teeKey;

    address alice; // tier 3 creator
    uint256 aliceKey;
    address bob = makeAddr("bob"); // tier 2 creator
    address carol = makeAddr("carol"); // tier 0
    address partner = makeAddr("partner");

    RloToken rlo;
    IdentityRegistry identity;
    ScoreRoot root;
    bytes32 snapRoot; // root of the last snapshot built by _finalizedSnapshot
    ReputationPassport passport;
    AccessGate gate;
    CampaignVault vault;
    DisputeModule dispute;
    DailyCheckIn checkin;
    SubmissionFeeEscrow escrow;

    function setUp() public virtual {
        vm.warp(1_765_000_000); // Dec 2025, deterministic UTC day
        (scorer, scorerKey) = makeAddrAndKey("scorer");
        (tee, teeKey) = makeAddrAndKey("tee");
        (alice, aliceKey) = makeAddrAndKey("alice");

        vm.startPrank(admin);
        rlo = new RloToken("Rialo", "RLO", admin, admin, 1_000_000_000 * ONE, 100_000_000 * ONE);
        identity = new IdentityRegistry(admin, tee);
        root = new ScoreRoot(admin, scorer);
        passport = new ReputationPassport(IScoreRoot(address(root)));
        gate = new AccessGate(IReputationPassport(address(passport)), IScoreRoot(address(root)));
        vault = new CampaignVault(admin, IAccessGate(address(gate)), treasury, 300);
        dispute = new DisputeModule(admin, IRloToken(address(rlo)), IScoreRoot(address(root)), treasury, 10 * ONE);
        root.grantRole(root.DISPUTE_MODULE_ROLE(), address(dispute));
        checkin = new DailyCheckIn(admin, IRloToken(address(rlo)), treasury, pool, ONE);
        escrow = new SubmissionFeeEscrow(
            admin, scorer, IRloToken(address(rlo)), IDailyCheckIn(address(checkin)), treasury, pool, 5 * ONE
        );
        assertTrue(rlo.transfer(alice, 1_000 * ONE));
        assertTrue(rlo.transfer(bob, 1_000 * ONE));
        assertTrue(rlo.transfer(carol, 1_000 * ONE));
        assertTrue(rlo.transfer(partner, 100_000 * ONE));
        vm.stopPrank();
    }

    // ---------- Merkle helpers (OZ sorted-pair, odd node promoted) ----------
    function _leafHash(LeafData memory l) internal pure returns (bytes32) {
        return keccak256(
            abi.encode(
                l.asOf,
                l.creator,
                l.repTotal,
                l.repSocial,
                l.repOnchain,
                l.repTrust,
                l.tier,
                l.mindshareBps,
                l.pointsScaled
            )
        );
    }

    function _hashPair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    function _root(bytes32[] memory leaves) internal pure returns (bytes32) {
        bytes32[] memory layer = leaves;
        while (layer.length > 1) {
            bytes32[] memory next = new bytes32[]((layer.length + 1) / 2);
            for (uint256 i = 0; i < layer.length; i += 2) {
                next[i / 2] = i + 1 < layer.length ? _hashPair(layer[i], layer[i + 1]) : layer[i];
            }
            layer = next;
        }
        return layer[0];
    }

    function _proof(bytes32[] memory leaves, uint256 index) internal pure returns (bytes32[] memory) {
        bytes32[] memory tmp = new bytes32[](32);
        uint256 n = 0;
        bytes32[] memory layer = leaves;
        uint256 idx = index;
        while (layer.length > 1) {
            uint256 sib = idx ^ 1;
            if (sib < layer.length) tmp[n++] = layer[sib];
            bytes32[] memory next = new bytes32[]((layer.length + 1) / 2);
            for (uint256 i = 0; i < layer.length; i += 2) {
                next[i / 2] = i + 1 < layer.length ? _hashPair(layer[i], layer[i + 1]) : layer[i];
            }
            layer = next;
            idx /= 2;
        }
        bytes32[] memory out = new bytes32[](n);
        for (uint256 i = 0; i < n; i++) {
            out[i] = tmp[i];
        }
        return out;
    }

    function _leaf(uint64 asOf, address who, uint16 rep, uint8 tier, uint32 ms)
        internal
        pure
        returns (LeafData memory)
    {
        return LeafData({
            asOf: asOf,
            creator: who,
            repTotal: rep,
            repSocial: rep,
            repOnchain: rep,
            repTrust: rep,
            tier: tier,
            mindshareBps: ms,
            pointsScaled: uint256(rep) * 1e6
        });
    }

    /// @dev Proposes + finalizes a snapshot taken now with alice (tier 3), bob (tier 2), carol (tier 0).
    function _finalizedSnapshot() internal returns (LeafData[] memory leaves, bytes32[] memory hashes) {
        uint64 asOf = uint64(block.timestamp);
        leaves = new LeafData[](3);
        leaves[0] = _leaf(asOf, alice, 520, 3, 600_000);
        leaves[1] = _leaf(asOf, bob, 320, 2, 400_000);
        leaves[2] = _leaf(asOf, carol, 50, 0, 0);
        hashes = new bytes32[](3);
        for (uint256 i = 0; i < 3; i++) {
            hashes[i] = _leafHash(leaves[i]);
        }
        snapRoot = _root(hashes);
        vm.prank(scorer);
        root.propose(snapRoot, "ipfs://manifest", asOf, 3, 120e6);
        vm.warp(block.timestamp + 48 hours);
        root.finalize(snapRoot);
    }

    function _mintPassports() internal returns (LeafData[] memory leaves, bytes32[] memory hashes) {
        (leaves, hashes) = _finalizedSnapshot();
        passport.mintOrSyncPassport(snapRoot, leaves[0], _proof(hashes, 0));
        passport.mintOrSyncPassport(snapRoot, leaves[1], _proof(hashes, 1));
    }

    function _permitSig(uint256 key, address owner, address spender, uint256 value, uint256 deadline)
        internal
        view
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"),
                owner,
                spender,
                value,
                rlo.nonces(owner),
                deadline
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", rlo.DOMAIN_SEPARATOR(), structHash));
        (v, r, s) = vm.sign(key, digest);
    }
}
