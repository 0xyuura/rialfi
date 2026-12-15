// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @title IdentityRegistry (spec §6.1)
/// @notice Binds one Rialo wallet to cross-platform social identities proven by a TEE/verifier attestation.
///         A social account can never be claimed by a second wallet (anti-Sybil); moving it needs a
///         two-sided migration with a 14-day timelock.
contract IdentityRegistry is AccessControl {
    bytes32 public constant TEE_ATTESTOR_ROLE = keccak256("TEE_ATTESTOR_ROLE");
    bytes32 public constant GOVERNANCE_ROLE = keccak256("GOVERNANCE_ROLE");
    uint64 public constant MIGRATION_DELAY = 14 days;
    uint8 public constant MAX_PLATFORM = 4; // 1 X, 2 Bluesky, 3 Farcaster, 4 Threads

    struct IdentityRecord {
        bytes32 platformIdHash;
        bytes32 proofHash;
        uint64 verifiedAt;
        bool revoked;
    }

    struct PendingMigration {
        address newWallet;
        uint64 unlockTime;
    }

    mapping(address => mapping(uint8 => IdentityRecord)) public identities;
    mapping(uint8 => mapping(bytes32 => address)) public ownerOfPlatformId;
    mapping(uint8 => mapping(bytes32 => PendingMigration)) public pendingMigrations;

    error InvalidPlatform();
    error InvalidAttestation();
    error AlreadyClaimedByAnotherWallet();
    error PlatformAlreadyBound();
    error NotOwner();
    error NoPendingMigration();
    error MigrationLocked();

    event IdentityRegistered(
        address indexed creator, uint8 indexed platform, bytes32 indexed platformIdHash, bytes32 proofHash
    );
    event IdentityMigrationInitiated(address indexed oldWallet, address indexed newWallet, uint64 unlockTime);
    event IdentityMigrated(address indexed oldWallet, address indexed newWallet, uint8 indexed platform);
    event IdentityRevoked(address indexed creator, uint8 indexed platform, bytes32 indexed platformIdHash);

    constructor(address admin, address teeAttestor) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(GOVERNANCE_ROLE, admin);
        _grantRole(TEE_ATTESTOR_ROLE, teeAttestor);
    }

    /// @notice Digest the TEE attestor signs (EIP-191) after verifying the social proof off-chain.
    function attestationDigest(address creator, uint8 platform, bytes32 platformIdHash, bytes32 proofHash)
        public
        view
        returns (bytes32)
    {
        return keccak256(abi.encode(block.chainid, address(this), creator, platform, platformIdHash, proofHash));
    }

    function registerIdentity(uint8 platform, bytes32 platformIdHash, bytes32 proofHash, bytes calldata teeAttestation)
        external
    {
        if (platform == 0 || platform > MAX_PLATFORM) revert InvalidPlatform();
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(
            attestationDigest(msg.sender, platform, platformIdHash, proofHash)
        );
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, teeAttestation);
        if (err != ECDSA.RecoverError.NoError || !hasRole(TEE_ATTESTOR_ROLE, signer)) revert InvalidAttestation();

        address owner = ownerOfPlatformId[platform][platformIdHash];
        if (owner != address(0) && owner != msg.sender) revert AlreadyClaimedByAnotherWallet();

        IdentityRecord storage rec = identities[msg.sender][platform];
        if (rec.verifiedAt != 0 && !rec.revoked && rec.platformIdHash != platformIdHash) revert PlatformAlreadyBound();

        identities[msg.sender][platform] = IdentityRecord(platformIdHash, proofHash, uint64(block.timestamp), false);
        ownerOfPlatformId[platform][platformIdHash] = msg.sender;
        emit IdentityRegistered(msg.sender, platform, platformIdHash, proofHash);
    }

    function initiateWalletMigration(address newWallet, uint8 platform, bytes32 platformIdHash) external {
        if (ownerOfPlatformId[platform][platformIdHash] != msg.sender) revert NotOwner();
        uint64 unlock = uint64(block.timestamp) + MIGRATION_DELAY;
        pendingMigrations[platform][platformIdHash] = PendingMigration(newWallet, unlock);
        emit IdentityMigrationInitiated(msg.sender, newWallet, unlock);
    }

    function cancelWalletMigration(uint8 platform, bytes32 platformIdHash) external {
        if (ownerOfPlatformId[platform][platformIdHash] != msg.sender) revert NotOwner();
        delete pendingMigrations[platform][platformIdHash];
    }

    /// @notice Second signature (the new wallet) after the timelock. Penalty history stays attached off-chain.
    function completeWalletMigration(address oldWallet, uint8 platform, bytes32 platformIdHash) external {
        PendingMigration memory pm = pendingMigrations[platform][platformIdHash];
        if (pm.newWallet == address(0) || pm.newWallet != msg.sender) revert NoPendingMigration();
        if (block.timestamp < pm.unlockTime) revert MigrationLocked();
        if (ownerOfPlatformId[platform][platformIdHash] != oldWallet) revert NotOwner();
        IdentityRecord storage existing = identities[msg.sender][platform];
        if (existing.verifiedAt != 0 && !existing.revoked) revert PlatformAlreadyBound();

        identities[msg.sender][platform] = identities[oldWallet][platform];
        delete identities[oldWallet][platform];
        ownerOfPlatformId[platform][platformIdHash] = msg.sender;
        delete pendingMigrations[platform][platformIdHash];
        emit IdentityMigrated(oldWallet, msg.sender, platform);
    }

    /// @notice Owner or governance (account compromise) can revoke. The binding stays reserved for the owner.
    function revokeIdentity(address creator, uint8 platform, bytes32 platformIdHash) external {
        if (msg.sender != creator && !hasRole(GOVERNANCE_ROLE, msg.sender)) revert NotOwner();
        IdentityRecord storage rec = identities[creator][platform];
        if (rec.platformIdHash != platformIdHash || rec.verifiedAt == 0) revert NotOwner();
        rec.revoked = true;
        emit IdentityRevoked(creator, platform, platformIdHash);
    }

    function isVerified(address creator, uint8 platform) public view returns (bool) {
        IdentityRecord storage rec = identities[creator][platform];
        return rec.verifiedAt != 0 && !rec.revoked;
    }

    function verifiedPlatformCount(address creator) external view returns (uint8 n) {
        for (uint8 p = 1; p <= MAX_PLATFORM; p++) {
            if (isVerified(creator, p)) n++;
        }
    }
}
