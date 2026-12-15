// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RialFiBase} from "./Base.t.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// AC-01: identities bound via TEE attestation, never claimable by a second wallet.
contract IdentityRegistryTest is RialFiBase {
    bytes32 constant X_ID = keccak256("x:alice:999");
    bytes32 constant BSKY_ID = keccak256("bluesky:did:plc:abc");
    bytes32 constant PROOF = keccak256("proof");

    function _attest(address creator, uint8 platform, bytes32 idHash, bytes32 proof) internal view returns (bytes memory) {
        bytes32 d = MessageHashUtils.toEthSignedMessageHash(identity.attestationDigest(creator, platform, idHash, proof));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(teeKey, d);
        return abi.encodePacked(r, s, v);
    }

    function _registerAliceX() internal {
        bytes memory att = _attest(alice, 1, X_ID, PROOF);
        vm.prank(alice);
        identity.registerIdentity(1, X_ID, PROOF, att);
    }

    function test_AC01_registerXAndBluesky() public {
        vm.startPrank(alice);
        identity.registerIdentity(1, X_ID, PROOF, _attest(alice, 1, X_ID, PROOF));
        identity.registerIdentity(2, BSKY_ID, PROOF, _attest(alice, 2, BSKY_ID, PROOF));
        vm.stopPrank();
        assertTrue(identity.isVerified(alice, 1));
        assertTrue(identity.isVerified(alice, 2));
        assertEq(identity.verifiedPlatformCount(alice), 2);
        assertEq(identity.ownerOfPlatformId(1, X_ID), alice);
    }

    function test_AC01_secondWalletCannotClaim() public {
        _registerAliceX();
        bytes memory att = _attest(bob, 1, X_ID, PROOF); // even with a valid attestation for bob
        vm.prank(bob);
        vm.expectRevert(IdentityRegistry.AlreadyClaimedByAnotherWallet.selector);
        identity.registerIdentity(1, X_ID, PROOF, att);
    }

    function test_rejectsForeignOrReplayedAttestation() public {
        bytes memory forAlice = _attest(alice, 1, X_ID, PROOF);
        vm.prank(bob); // replay alice's attestation from bob
        vm.expectRevert(IdentityRegistry.InvalidAttestation.selector);
        identity.registerIdentity(1, X_ID, PROOF, forAlice);

        bytes32 d = MessageHashUtils.toEthSignedMessageHash(identity.attestationDigest(alice, 1, X_ID, PROOF));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(aliceKey, d); // not a TEE attestor
        vm.prank(alice);
        vm.expectRevert(IdentityRegistry.InvalidAttestation.selector);
        identity.registerIdentity(1, X_ID, PROOF, abi.encodePacked(r, s, v));
    }

    function test_onePlatformIdPerWallet() public {
        _registerAliceX();
        bytes32 other = keccak256("x:alice-alt");
        bytes memory att = _attest(alice, 1, other, PROOF);
        vm.prank(alice);
        vm.expectRevert(IdentityRegistry.PlatformAlreadyBound.selector);
        identity.registerIdentity(1, other, PROOF, att);
    }

    function test_migrationNeedsTimelockAndNewWallet() public {
        _registerAliceX();
        vm.prank(alice);
        identity.initiateWalletMigration(bob, 1, X_ID);

        vm.prank(bob);
        vm.expectRevert(IdentityRegistry.MigrationLocked.selector);
        identity.completeWalletMigration(alice, 1, X_ID);

        vm.prank(carol);
        vm.expectRevert(IdentityRegistry.NoPendingMigration.selector);
        identity.completeWalletMigration(alice, 1, X_ID);

        vm.warp(block.timestamp + 14 days);
        vm.prank(bob);
        identity.completeWalletMigration(alice, 1, X_ID);
        assertEq(identity.ownerOfPlatformId(1, X_ID), bob);
        assertTrue(identity.isVerified(bob, 1));
        assertFalse(identity.isVerified(alice, 1));
    }

    function test_revokeKeepsReservation() public {
        _registerAliceX();
        vm.prank(bob);
        vm.expectRevert(IdentityRegistry.NotOwner.selector);
        identity.revokeIdentity(alice, 1, X_ID);
        vm.prank(admin); // governance on compromise
        identity.revokeIdentity(alice, 1, X_ID);
        assertFalse(identity.isVerified(alice, 1));
        bytes memory att = _attest(bob, 1, X_ID, PROOF);
        vm.prank(bob);
        vm.expectRevert(IdentityRegistry.AlreadyClaimedByAnotherWallet.selector);
        identity.registerIdentity(1, X_ID, PROOF, att);
    }
}
