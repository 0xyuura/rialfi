// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RialFiBase} from "./Base.t.sol";
import {ScoreRoot} from "../src/ScoreRoot.sol";
import {ReputationPassport} from "../src/ReputationPassport.sol";
import {LeafData, PassportData} from "../src/RialFiTypes.sol";

/// AC-06: optimistic standings snapshots (48h window each) + soulbound passport; standings never reset.
contract ScoreRootPassportTest is RialFiBase {
    function test_leafHashMatchesTypeScriptCore() public pure {
        // vector produced by packages/core leafHash() — keeps off-chain and on-chain encodings in lock-step
        LeafData memory l = LeafData({
            asOf: 1_797_000_000,
            creator: 0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf,
            repTotal: 612,
            repSocial: 540,
            repOnchain: 700,
            repTrust: 650,
            tier: 3,
            mindshareBps: 123_456,
            pointsScaled: 245_120_000
        });
        assertEq(_leafHash(l), 0xb73bc5b6ae4b6b5fb1ab5a45e79f053243b54ca37be8f1b86e583590a8bab28e);
    }

    function _single(uint64 asOf, address who, uint16 rep, uint8 tier) internal returns (bytes32 h, LeafData memory l) {
        l = _leaf(asOf, who, rep, tier, 1_000_000);
        h = _leafHash(l);
        vm.prank(scorer);
        root.propose(h, "cid", asOf, 1, 0);
    }

    function test_AC06_finalizeOnlyAfter48h() public {
        (bytes32 h,) = _single(uint64(block.timestamp), alice, 500, 3);
        assertTrue(root.isInChallengeWindow(h));
        vm.expectRevert(ScoreRoot.ChallengeWindowOpen.selector);
        root.finalize(h);
        vm.warp(block.timestamp + 48 hours - 1);
        vm.expectRevert(ScoreRoot.ChallengeWindowOpen.selector);
        root.finalize(h);
        vm.warp(block.timestamp + 1);
        root.finalize(h); // permissionless — Reactive Transaction target
        assertTrue(root.isFinalized(h));
        assertEq(root.latestFinalizedRoot(), h);
        assertEq(root.latestFinalizedAsOf(), uint64(block.timestamp - 48 hours));
        vm.expectRevert(ScoreRoot.InvalidStatus.selector);
        root.finalize(h);
    }

    function test_snapshotsOverlapEvery6h_andLatestTracksNewestAsOf() public {
        uint64 t0 = uint64(block.timestamp);
        (bytes32 a,) = _single(t0, alice, 500, 3);
        vm.warp(t0 + 6 hours);
        (bytes32 b,) = _single(t0 + 6 hours, alice, 510, 3);
        vm.warp(t0 + 54 hours);
        // finalize the newer one first; the older one must not move "latest" back
        root.finalize(b);
        root.finalize(a);
        assertEq(root.latestFinalizedRoot(), b);
        assertEq(root.latestFinalizedAsOf(), t0 + 6 hours);
    }

    function test_proposeRules() public {
        vm.expectRevert();
        root.propose(bytes32(uint256(1)), "cid", uint64(block.timestamp), 1, 0); // not the scorer
        vm.startPrank(scorer);
        vm.expectRevert(ScoreRoot.InvalidRoot.selector);
        root.propose(bytes32(0), "cid", uint64(block.timestamp), 1, 0);
        vm.expectRevert(ScoreRoot.SnapshotOutOfOrder.selector);
        root.propose(bytes32(uint256(1)), "cid", uint64(block.timestamp + 1), 1, 0); // future
        root.propose(bytes32(uint256(1)), "cid", uint64(block.timestamp), 1, 0);
        vm.expectRevert(ScoreRoot.InvalidStatus.selector);
        root.propose(bytes32(uint256(1)), "cid", uint64(block.timestamp), 1, 0); // same root again
        vm.expectRevert(ScoreRoot.SnapshotOutOfOrder.selector);
        root.propose(bytes32(uint256(2)), "cid", uint64(block.timestamp), 1, 0); // not newer
        vm.stopPrank();
    }

    function test_AC06_mintWithValidProof_andSoulbound() public {
        (LeafData[] memory leaves, bytes32[] memory hashes) = _finalizedSnapshot();
        passport.mintOrSyncPassport(snapRoot, leaves[0], _proof(hashes, 0));
        uint256 id = passport.passportOf(alice);
        assertEq(id, 1);
        assertEq(passport.ownerOf(id), alice);
        PassportData memory p = passport.getPassport(alice);
        assertEq(p.tier, 3);
        assertEq(p.repTotal, 520);
        assertEq(p.lastAsOf, leaves[0].asOf);
        assertTrue(passport.locked(id));
        assertTrue(passport.supportsInterface(0xb45a3c0e));

        vm.startPrank(alice);
        vm.expectRevert(ReputationPassport.ErrSoulboundNonTransferable.selector);
        passport.transferFrom(alice, bob, id);
        vm.expectRevert(ReputationPassport.ErrSoulboundNonTransferable.selector);
        passport.safeTransferFrom(alice, bob, id);
        vm.expectRevert(ReputationPassport.ErrSoulboundNonTransferable.selector);
        passport.safeTransferFrom(alice, bob, id, "");
        vm.expectRevert(ReputationPassport.ErrSoulboundNonTransferable.selector);
        passport.approve(bob, id);
        vm.expectRevert(ReputationPassport.ErrSoulboundNonTransferable.selector);
        passport.setApprovalForAll(bob, true);
        vm.stopPrank();
        assertEq(passport.ownerOf(id), alice);
    }

    function test_rejectsBadProof_unfinalized_tier0_stale_andWrongAsOf() public {
        (LeafData[] memory leaves, bytes32[] memory hashes) = _finalizedSnapshot();
        LeafData memory forged = leaves[1];
        forged.tier = 5;
        bytes32[] memory proofB = _proof(hashes, 1);
        vm.expectRevert(ReputationPassport.InvalidProof.selector);
        passport.mintOrSyncPassport(snapRoot, forged, proofB);

        // a leaf from another moment cannot ride this root (fresh copy: memory structs alias)
        LeafData memory shifted = _leaf(leaves[0].asOf + 1, alice, 520, 3, 600_000);
        bytes32[] memory proofA0 = _proof(hashes, 0);
        vm.expectRevert(ReputationPassport.InvalidProof.selector);
        passport.mintOrSyncPassport(snapRoot, shifted, proofA0);

        bytes32[] memory proofC = _proof(hashes, 2);
        vm.expectRevert(ReputationPassport.TierTooLowToMint.selector);
        passport.mintOrSyncPassport(snapRoot, leaves[2], proofC);

        passport.mintOrSyncPassport(snapRoot, leaves[0], _proof(hashes, 0));
        bytes32[] memory proofA = _proof(hashes, 0);
        vm.expectRevert(ReputationPassport.StaleSnapshot.selector);
        passport.mintOrSyncPassport(snapRoot, leaves[0], proofA);

        // newer snapshot proposed but not finalized
        (bytes32 h2, LeafData memory l2) = _single(uint64(block.timestamp), alice, 700, 4);
        vm.expectRevert(ReputationPassport.NotFinalized.selector);
        passport.mintOrSyncPassport(h2, l2, new bytes32[](0));
    }

    function test_voidedSnapshotCannotMint() public {
        (bytes32 h, LeafData memory l) = _single(uint64(block.timestamp), alice, 500, 3);
        vm.prank(bob);
        rlo.approve(address(dispute), type(uint256).max);
        vm.prank(bob);
        uint64 id = dispute.openDispute(h, keccak256("s"), 1, "e", 10 * ONE);
        vm.prank(admin);
        dispute.resolveDispute(id, true, "");
        assertFalse(root.verifyLeaf(h, l, new bytes32[](0)));
        vm.warp(block.timestamp + 48 hours);
        vm.expectRevert(ReputationPassport.NotFinalized.selector);
        passport.mintOrSyncPassport(h, l, new bytes32[](0));
    }

    function test_syncUpdatesTierAndKeepsPeak() public {
        _mintPassports();
        uint64 t1 = uint64(block.timestamp);
        (bytes32 h2, LeafData memory l2) = _single(t1, alice, 310, 2);
        vm.warp(block.timestamp + 48 hours);
        root.finalize(h2);
        passport.mintOrSyncPassport(h2, l2, new bytes32[](0));
        PassportData memory p = passport.getPassport(alice);
        assertEq(p.tier, 2);
        assertEq(p.peakTier, 3);
        assertEq(p.lastAsOf, t1);
    }

    function test_tokenURIIsOnchainJson() public {
        _mintPassports();
        string memory uri = passport.tokenURI(1);
        assertEq(bytes(uri).length > 100, true);
        assertEq(_startsWith(uri, "data:application/json;base64,"), true);
    }

    function _startsWith(string memory s, string memory p) internal pure returns (bool) {
        bytes memory a = bytes(s);
        bytes memory b = bytes(p);
        if (a.length < b.length) return false;
        for (uint256 i = 0; i < b.length; i++) {
            if (a[i] != b[i]) return false;
        }
        return true;
    }
}
