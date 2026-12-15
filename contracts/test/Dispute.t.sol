// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RialFiBase} from "./Base.t.sol";
import {EpochScoreRoot} from "../src/EpochScoreRoot.sol";
import {DisputeModule} from "../src/DisputeModule.sol";

/// AC-08: disputes within 48h block finalization until resolved; bond returned or slashed.
contract DisputeTest is RialFiBase {
    bytes32 constant SUB = keccak256("submission-1");
    bytes32 constant ROOT1 = keccak256("root1");
    bytes32 constant ROOT2 = keccak256("root2");

    function setUp() public override {
        super.setUp();
        vm.prank(scorer);
        root.proposeEpochRoot(1, ROOT1, "cid", 10, 0);
        vm.prank(bob);
        rlo.approve(address(dispute), type(uint256).max);
    }

    function _open() internal returns (uint64 id) {
        vm.prank(bob);
        id = dispute.openDispute(1, SUB, 1, "ipfs://evidence", 10 * ONE);
    }

    function test_AC08_openBlocksFinalization_upheldReturnsBondAndAmends() public {
        uint64 id = _open();
        assertEq(root.openDisputes(1), 1);
        vm.warp(block.timestamp + 48 hours);
        vm.expectRevert(EpochScoreRoot.DisputesOpen.selector);
        root.finalizeEpoch(1);

        uint256 before = rlo.balanceOf(bob);
        vm.prank(admin);
        dispute.resolveDispute(id, true, ROOT2, "cid2", hex"aa");
        assertEq(rlo.balanceOf(bob) - before, 10 * ONE); // bonus pool still empty
        (bytes32 merkleRoot,,,,,,,) = root.epochs(1);
        assertEq(merkleRoot, ROOT2);
        root.finalizeEpoch(1);
        assertTrue(root.isFinalized(1));
    }

    function test_AC08_rejectedSlashesBond() public {
        uint64 id = _open();
        uint256 bobBefore = rlo.balanceOf(bob);
        vm.prank(admin);
        dispute.resolveDispute(id, false, bytes32(0), "", hex"bb");
        assertEq(rlo.balanceOf(bob), bobBefore);
        assertEq(rlo.balanceOf(treasury), 5 * ONE);
        assertEq(dispute.incentivePool(), 5 * ONE);
        (bytes32 merkleRoot,,,,,,,) = root.epochs(1);
        assertEq(merkleRoot, ROOT1);

        // the slashed half funds the next upheld challenger's bonus
        uint64 id2 = _open();
        uint256 b2 = rlo.balanceOf(bob);
        vm.prank(admin);
        dispute.resolveDispute(id2, true, bytes32(0), "", hex"");
        assertEq(rlo.balanceOf(bob) - b2, 15 * ONE);
    }

    function test_cannotOpenAfterWindowOrWithLowBond() public {
        vm.prank(bob);
        vm.expectRevert(DisputeModule.BondTooLow.selector);
        dispute.openDispute(1, SUB, 1, "e", 1 * ONE);
        vm.warp(block.timestamp + 48 hours);
        vm.prank(bob);
        vm.expectRevert(EpochScoreRoot.ChallengeWindowClosed.selector);
        dispute.openDispute(1, SUB, 1, "e", 10 * ONE);
    }

    function test_onlyResolver() public {
        uint64 id = _open();
        vm.prank(bob);
        vm.expectRevert();
        dispute.resolveDispute(id, true, bytes32(0), "", "");
    }

    function test_staleDisputeExpiresAfter72h() public {
        uint64 id = _open();
        vm.expectRevert(DisputeModule.NotExpired.selector);
        dispute.expireStaleDispute(id);
        vm.warp(block.timestamp + 72 hours);
        uint256 before = rlo.balanceOf(bob);
        dispute.expireStaleDispute(id);
        assertEq(rlo.balanceOf(bob) - before, 10 * ONE);
        root.finalizeEpoch(1);
        vm.expectRevert(DisputeModule.NotOpen.selector);
        dispute.expireStaleDispute(id);
    }

    function test_permitBond() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _permitSig(aliceKey, alice, address(dispute), 10 * ONE, deadline);
        vm.prank(alice);
        dispute.openDisputeWithPermit(1, SUB, 2, "e", 10 * ONE, deadline, v, r, s);
        assertEq(rlo.balanceOf(address(dispute)), 10 * ONE);
    }
}
