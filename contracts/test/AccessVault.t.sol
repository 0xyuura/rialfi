// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RialFiBase} from "./Base.t.sol";
import {AccessGate} from "../src/AccessGate.sol";
import {CampaignVault} from "../src/CampaignVault.sol";
import {LeafData, IAccessGate} from "../src/RialFiTypes.sol";

/// AC-07: AccessGate (minTier 3) + CampaignVault (ACCESS_ALLOWLIST) and the X-policy invariant.
contract AccessVaultTest is RialFiBase {
    function _gate(uint8 minTier, uint32 minMs, uint64 maxAge, uint32 spots) internal returns (uint64 id) {
        vm.prank(partner);
        id = gate.createGate(
            AccessGate.GateConfig({
                minTier: minTier,
                minRepScore: 0,
                minMindshareBps: minMs,
                maxAgeSeconds: maxAge,
                maxSpots: spots,
                active: true
            })
        );
    }

    function test_AC07_tier3GrantedTier2Rejected() public {
        _mintPassports();
        uint64 g = _gate(3, 0, 0, 0);
        vm.prank(alice);
        gate.claimAccessSpot(g);
        assertTrue(gate.hasAccess(g, alice));

        vm.prank(bob);
        vm.expectRevert(AccessGate.TierTooLow.selector);
        gate.claimAccessSpot(g);
        assertFalse(gate.hasAccess(g, bob));

        vm.prank(carol);
        vm.expectRevert(AccessGate.NoPassport.selector);
        gate.claimAccessSpot(g);

        vm.prank(alice);
        vm.expectRevert(AccessGate.AlreadyGranted.selector);
        gate.claimAccessSpot(g);
    }

    function test_spotsAndMindshareProofGate() public {
        (LeafData[] memory leaves, bytes32[] memory hashes) = _mintPassports();
        uint64 g = _gate(2, 500_000, 0, 1);
        vm.prank(alice);
        vm.expectRevert(AccessGate.ProofRequired.selector);
        gate.claimAccessSpot(g);

        vm.prank(bob); // tier 2 but only 40% mindshare
        vm.expectRevert(AccessGate.MindshareTooLow.selector);
        gate.claimAccessSpotWithProof(g, snapRoot, leaves[1], _proof(hashes, 1));

        vm.prank(bob); // cannot use alice's leaf
        vm.expectRevert(AccessGate.InvalidProof.selector);
        gate.claimAccessSpotWithProof(g, snapRoot, leaves[0], _proof(hashes, 0));

        vm.prank(alice);
        gate.claimAccessSpotWithProof(g, snapRoot, leaves[0], _proof(hashes, 0));
        assertTrue(gate.hasAccess(g, alice));
    }

    function test_maxAgeRejectsStalePassport() public {
        _mintPassports(); // snapshot asOf = t0, now = t0 + 48h
        uint64 g = _gate(1, 0, 3 days, 0);
        vm.prank(alice);
        gate.claimAccessSpot(g);
        vm.warp(block.timestamp + 2 days);
        vm.prank(bob);
        vm.expectRevert(AccessGate.PassportStale.selector);
        gate.claimAccessSpot(g);
    }

    function test_maxSpotsAndInactive() public {
        _mintPassports();
        uint64 g = _gate(1, 0, 0, 1);
        vm.prank(alice);
        gate.claimAccessSpot(g);
        vm.prank(bob);
        vm.expectRevert(AccessGate.NoSpotsLeft.selector);
        gate.claimAccessSpot(g);

        uint64 g2 = _gate(1, 0, 0, 0);
        vm.prank(partner);
        gate.setGateActive(g2, false);
        vm.prank(bob);
        vm.expectRevert(AccessGate.GateInactive.selector);
        gate.claimAccessSpot(g2);
    }

    function test_rejectsXApiPostBounty() public {
        uint64 g = _gate(3, 0, 0, 0);
        vm.prank(partner);
        vm.expectRevert(CampaignVault.ErrNonCompliantRewardMode.selector);
        vault.createCampaign(
            keccak256("c"), 0, g, address(rlo), 0, uint64(block.timestamp), uint64(block.timestamp + 1 days)
        );
        vm.prank(partner);
        vm.expectRevert(CampaignVault.ErrNonCompliantRewardMode.selector);
        vault.createCampaign(
            keccak256("c"), 9, g, address(rlo), 0, uint64(block.timestamp), uint64(block.timestamp + 1 days)
        );
    }

    function test_AC07_allowlistCampaign() public {
        _mintPassports();
        uint64 g = _gate(3, 0, 0, 0);
        bytes32 cid = keccak256("rialo-beta");
        vm.prank(partner);
        vault.createCampaign(cid, 1, g, address(0), 0, uint64(block.timestamp), uint64(block.timestamp + 7 days));

        vm.prank(alice);
        vm.expectRevert(CampaignVault.NoAccess.selector);
        vault.claimAllocation(cid, 0, new bytes32[](0));

        vm.prank(alice);
        gate.claimAccessSpot(g);
        vm.prank(alice);
        vault.claimAllocation(cid, 0, new bytes32[](0));
        assertTrue(vault.claimed(cid, alice));

        vm.prank(alice);
        vm.expectRevert(CampaignVault.AlreadyClaimed.selector);
        vault.claimAllocation(cid, 0, new bytes32[](0));
    }

    function test_grantCampaignFeeMerkleAndWithdraw() public {
        _mintPassports();
        uint64 g = _gate(2, 0, 0, 0);
        bytes32 cid = keccak256("builder-grant");
        uint256 budget = 10_000 * ONE;
        vm.startPrank(partner);
        rlo.approve(address(vault), budget);
        vault.createCampaign(cid, 2, g, address(rlo), budget, uint64(block.timestamp), uint64(block.timestamp + 7 days));
        vm.stopPrank();
        assertEq(rlo.balanceOf(treasury), (budget * 300) / 10_000); // 3% ≤ 5% cap

        bytes32[] memory alloc = new bytes32[](2);
        alloc[0] = keccak256(abi.encode(cid, alice, 3_000 * ONE));
        alloc[1] = keccak256(abi.encode(cid, bob, 1_000 * ONE));
        vm.prank(partner);
        vault.setCampaignAllocationRoot(cid, _root(alloc));
        vm.prank(partner);
        vm.expectRevert(CampaignVault.RootAlreadySet.selector);
        vault.setCampaignAllocationRoot(cid, bytes32(0));

        vm.prank(alice);
        gate.claimAccessSpot(g);
        uint256 before = rlo.balanceOf(alice);
        vm.prank(alice);
        vm.expectRevert(CampaignVault.InvalidProof.selector);
        vault.claimAllocation(cid, 9_000 * ONE, _proof(alloc, 0));
        vm.prank(alice);
        vault.claimAllocation(cid, 3_000 * ONE, _proof(alloc, 0));
        assertEq(rlo.balanceOf(alice) - before, 3_000 * ONE);

        vm.prank(partner);
        vm.expectRevert(CampaignVault.TooEarly.selector);
        vault.withdrawUnclaimed(cid);
        vm.warp(block.timestamp + 14 days + 1);
        uint256 pb = rlo.balanceOf(partner);
        vm.prank(partner);
        vault.withdrawUnclaimed(cid);
        assertEq(rlo.balanceOf(partner) - pb, budget - (budget * 300) / 10_000 - 3_000 * ONE);
    }

    function test_feeCap() public {
        vm.expectRevert(CampaignVault.FeeTooHigh.selector);
        new CampaignVault(admin, IAccessGate(address(gate)), treasury, 501);
    }
}
