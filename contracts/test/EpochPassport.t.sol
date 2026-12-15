// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RialFiBase} from "./Base.t.sol";
import {EpochScoreRoot} from "../src/EpochScoreRoot.sol";
import {ReputationPassport} from "../src/ReputationPassport.sol";
import {LeafData, PassportData} from "../src/RialFiTypes.sol";

/// AC-06: optimistic Merkle root (48h) + soulbound passport.
contract EpochPassportTest is RialFiBase {
    function test_leafHashMatchesTypeScriptCore() public pure {
        // vector produced by packages/core leafHash() — keeps off-chain and on-chain encodings in lock-step
        LeafData memory l = LeafData({
            epochId: 7,
            creator: 0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf,
            repTotal: 612,
            repSocial: 540,
            repOnchain: 700,
            repTrust: 650,
            tier: 3,
            mindshareBps: 123_456,
            epochPointsScaled: 245_120_000
        });
        assertEq(_leafHash(l), 0x206fde9dfd00113ab6da0ed55fb167732a2db470dc206ab6ef6d6197705c888f);
    }

    function test_AC06_finalizeOnlyAfter48h() public {
        bytes32[] memory h = new bytes32[](1);
        h[0] = _leafHash(_leaf(1, alice, 500, 3, 1_000_000));
        vm.prank(scorer);
        root.proposeEpochRoot(1, h[0], "cid", 1, 0);
        assertTrue(root.isInChallengeWindow(1));
        vm.expectRevert(EpochScoreRoot.ChallengeWindowOpen.selector);
        root.finalizeEpoch(1);
        vm.warp(block.timestamp + 48 hours - 1);
        vm.expectRevert(EpochScoreRoot.ChallengeWindowOpen.selector);
        root.finalizeEpoch(1);
        vm.warp(block.timestamp + 1);
        root.finalizeEpoch(1); // permissionless — Reactive Transaction target
        assertTrue(root.isFinalized(1));
        assertEq(root.latestFinalizedEpoch(), 1);
    }

    function test_onlyScorerProposes() public {
        vm.expectRevert();
        root.proposeEpochRoot(1, bytes32(uint256(1)), "cid", 1, 0);
    }

    function test_AC06_mintWithValidProof_andSoulbound() public {
        (LeafData[] memory leaves, bytes32[] memory hashes) = _finalizedEpoch(1);
        passport.mintOrSyncPassport(1, leaves[0], _proof(hashes, 0));
        uint256 id = passport.passportOf(alice);
        assertEq(id, 1);
        assertEq(passport.ownerOf(id), alice);
        PassportData memory p = passport.getPassport(alice);
        assertEq(p.tier, 3);
        assertEq(p.repTotal, 520);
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

    function test_rejectsBadProof_unfinalized_tier0_andStale() public {
        (LeafData[] memory leaves, bytes32[] memory hashes) = _finalizedEpoch(1);
        LeafData memory forged = leaves[1];
        forged.tier = 5;
        bytes32[] memory proofB = _proof(hashes, 1);
        vm.expectRevert(ReputationPassport.InvalidProof.selector);
        passport.mintOrSyncPassport(1, forged, proofB);

        bytes32[] memory proofC = _proof(hashes, 2);
        vm.expectRevert(ReputationPassport.TierTooLowToMint.selector);
        passport.mintOrSyncPassport(1, leaves[2], proofC);

        passport.mintOrSyncPassport(1, leaves[0], _proof(hashes, 0));
        bytes32[] memory proofA = _proof(hashes, 0);
        vm.expectRevert(ReputationPassport.StaleEpoch.selector);
        passport.mintOrSyncPassport(1, leaves[0], proofA);

        // epoch 2 proposed but not finalized
        bytes32 h2 = _leafHash(_leaf(2, alice, 700, 4, 1));
        vm.prank(scorer);
        root.proposeEpochRoot(2, h2, "cid2", 1, 0);
        vm.expectRevert(ReputationPassport.EpochNotFinalized.selector);
        passport.mintOrSyncPassport(2, _leaf(2, alice, 700, 4, 1), new bytes32[](0));
    }

    function test_syncUpdatesTierAndKeepsPeak() public {
        _mintPassports(1);
        bytes32 h2 = _leafHash(_leaf(2, alice, 310, 2, 1_000_000));
        vm.prank(scorer);
        root.proposeEpochRoot(2, h2, "cid2", 1, 0);
        vm.warp(block.timestamp + 48 hours);
        root.finalizeEpoch(2);
        passport.mintOrSyncPassport(2, _leaf(2, alice, 310, 2, 1_000_000), new bytes32[](0));
        PassportData memory p = passport.getPassport(alice);
        assertEq(p.tier, 2);
        assertEq(p.peakTier, 3);
        assertEq(p.lastEpochId, 2);
    }

    function test_tokenURIIsOnchainJson() public {
        _mintPassports(1);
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
