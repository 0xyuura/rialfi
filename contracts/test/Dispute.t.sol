// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RialFiBase} from "./Base.t.sol";
import {ScoreRoot} from "../src/ScoreRoot.sol";
import {DisputeModule} from "../src/DisputeModule.sol";

/// AC-08: disputes within 48h block finalization until resolved; an upheld dispute voids the snapshot.
contract DisputeTest is RialFiBase {
    bytes32 constant SUB = keccak256("submission-1");
    bytes32 constant ROOT1 = keccak256("root1");

    function setUp() public override {
        super.setUp();
        vm.prank(scorer);
        root.propose(ROOT1, "cid", uint64(block.timestamp), 10, 0);
        vm.prank(bob);
        rlo.approve(address(dispute), type(uint256).max);
    }

    function _open() internal returns (uint64 id) {
        vm.prank(bob);
        id = dispute.openDispute(ROOT1, SUB, 1, "ipfs://evidence", 10 * ONE);
    }

    function _status(bytes32 r) internal view returns (ScoreRoot.Status s) {
        (,,,, s,,,) = root.snapshots(r);
    }

    function test_AC08_openBlocksFinalization_upheldVoidsAndReturnsBond() public {
        uint64 id = _open();
        assertEq(root.openDisputes(ROOT1), 1);
        assertEq(uint8(_status(ROOT1)), uint8(ScoreRoot.Status.CHALLENGED));
        vm.warp(block.timestamp + 48 hours);
        vm.expectRevert(ScoreRoot.DisputesOpen.selector);
        root.finalize(ROOT1);

        uint256 before = rlo.balanceOf(bob);
        vm.prank(admin);
        dispute.resolveDispute(id, true, hex"aa");
        assertEq(rlo.balanceOf(bob) - before, 10 * ONE); // bonus pool still empty
        assertEq(uint8(_status(ROOT1)), uint8(ScoreRoot.Status.VOIDED));
        vm.expectRevert(ScoreRoot.InvalidStatus.selector);
        root.finalize(ROOT1);
        assertFalse(root.isFinalized(ROOT1));
        assertEq(root.latestFinalizedRoot(), bytes32(0));
    }

    function test_AC08_rejectedSlashesBond_andRootCanFinalize() public {
        uint64 id = _open();
        uint256 bobBefore = rlo.balanceOf(bob);
        vm.prank(admin);
        dispute.resolveDispute(id, false, hex"bb");
        assertEq(rlo.balanceOf(bob), bobBefore);
        assertEq(rlo.balanceOf(treasury), 5 * ONE);
        assertEq(dispute.incentivePool(), 5 * ONE);
        assertEq(uint8(_status(ROOT1)), uint8(ScoreRoot.Status.PROPOSED));

        // the slashed half funds the next upheld challenger's bonus
        uint64 id2 = _open();
        uint256 b2 = rlo.balanceOf(bob);
        vm.prank(admin);
        dispute.resolveDispute(id2, true, hex"");
        assertEq(rlo.balanceOf(bob) - b2, 15 * ONE);
    }

    function test_twoDisputes_oneUpheldStillVoids() public {
        uint64 a = _open();
        uint64 b = _open();
        vm.startPrank(admin);
        dispute.resolveDispute(a, true, hex"");
        dispute.resolveDispute(b, false, hex"");
        vm.stopPrank();
        assertEq(uint8(_status(ROOT1)), uint8(ScoreRoot.Status.VOIDED));
        assertEq(root.openDisputes(ROOT1), 0);
    }

    function test_cannotOpenAfterWindowOrWithLowBond() public {
        vm.prank(bob);
        vm.expectRevert(DisputeModule.BondTooLow.selector);
        dispute.openDispute(ROOT1, SUB, 1, "e", 1 * ONE);
        vm.warp(block.timestamp + 48 hours);
        vm.prank(bob);
        vm.expectRevert(ScoreRoot.ChallengeWindowClosed.selector);
        dispute.openDispute(ROOT1, SUB, 1, "e", 10 * ONE);
    }

    function test_cannotDisputeUnknownRoot() public {
        vm.prank(bob);
        vm.expectRevert(ScoreRoot.ChallengeWindowClosed.selector);
        dispute.openDispute(keccak256("nope"), SUB, 1, "e", 10 * ONE);
    }

    function test_onlyResolver() public {
        uint64 id = _open();
        vm.prank(bob);
        vm.expectRevert();
        dispute.resolveDispute(id, true, "");
    }

    function test_staleDisputeExpiresAfter72h() public {
        uint64 id = _open();
        vm.expectRevert(DisputeModule.NotExpired.selector);
        dispute.expireStaleDispute(id);
        vm.warp(block.timestamp + 72 hours);
        uint256 before = rlo.balanceOf(bob);
        dispute.expireStaleDispute(id);
        assertEq(rlo.balanceOf(bob) - before, 10 * ONE);
        root.finalize(ROOT1);
        assertTrue(root.isFinalized(ROOT1));
        vm.expectRevert(DisputeModule.NotOpen.selector);
        dispute.expireStaleDispute(id);
    }

    function test_permitBond() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _permitSig(aliceKey, alice, address(dispute), 10 * ONE, deadline);
        vm.prank(alice);
        dispute.openDisputeWithPermit(ROOT1, SUB, 2, "e", 10 * ONE, deadline, v, r, s);
        assertEq(rlo.balanceOf(address(dispute)), 10 * ONE);
    }
}
