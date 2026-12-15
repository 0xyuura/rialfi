// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IAccessGate} from "./RialFiTypes.sol";

/// @title CampaignVault (spec §6.4)
/// @notice Escrows partner grants / perks that are unlocked by reputation (AccessGate), never per-post X payouts.
contract CampaignVault is AccessControl, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @dev X_API_POST_BOUNTY exists only so it can be explicitly rejected (Jan 2026 X policy invariant).
    enum RewardMode {
        X_API_POST_BOUNTY,
        ACCESS_ALLOWLIST,
        ECOSYSTEM_GRANT,
        PARTNER_PERK
    }

    struct Campaign {
        address partner;
        address rewardToken;
        uint256 totalDeposited;
        uint256 remainingBalance;
        RewardMode rewardMode;
        uint64 accessGateId;
        bytes32 merkleRoot;
        uint64 claimStart;
        uint64 claimEnd;
        bool paused;
    }

    uint16 public constant MAX_PROTOCOL_FEE_BPS = 500; // ≤ 5%
    uint64 public constant WITHDRAW_GRACE = 7 days;

    IAccessGate public immutable accessGate;
    address public treasury;
    uint16 public protocolFeeBps;

    mapping(bytes32 => Campaign) public campaigns;
    mapping(bytes32 => mapping(address => bool)) public claimed;

    error ErrNonCompliantRewardMode();
    error CampaignExists();
    error UnknownCampaign();
    error NotPartner();
    error InvalidWindow();
    error UnknownGate();
    error RootAlreadySet();
    error ClaimWindowClosed();
    error Paused();
    error NoAccess();
    error AlreadyClaimed();
    error InvalidProof();
    error TooEarly();
    error FeeTooHigh();

    event CampaignCreated(
        bytes32 indexed campaignId, address indexed partner, uint8 rewardMode, uint64 accessGateId, uint256 budget
    );
    event AllocationRootSet(bytes32 indexed campaignId, bytes32 allocationRoot);
    event AllocationClaimed(bytes32 indexed campaignId, address indexed creator, uint256 amount);
    event UnclaimedWithdrawn(bytes32 indexed campaignId, address indexed partner, uint256 amount);
    event CampaignPaused(bytes32 indexed campaignId, bool paused);

    constructor(address admin, IAccessGate gate, address treasury_, uint16 feeBps) {
        if (feeBps > MAX_PROTOCOL_FEE_BPS) revert FeeTooHigh();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        accessGate = gate;
        treasury = treasury_;
        protocolFeeBps = feeBps;
    }

    function setProtocolFee(uint16 feeBps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (feeBps > MAX_PROTOCOL_FEE_BPS) revert FeeTooHigh();
        protocolFeeBps = feeBps;
    }

    function createCampaign(
        bytes32 campaignId,
        uint8 rewardMode,
        uint64 accessGateId,
        address rewardToken,
        uint256 budget,
        uint64 claimStart,
        uint64 claimEnd
    ) external nonReentrant {
        if (rewardMode == uint8(RewardMode.X_API_POST_BOUNTY) || rewardMode > uint8(RewardMode.PARTNER_PERK)) {
            revert ErrNonCompliantRewardMode();
        }
        if (campaigns[campaignId].partner != address(0)) revert CampaignExists();
        if (claimEnd <= claimStart) revert InvalidWindow();
        if (accessGate.gateOwner(accessGateId) == address(0)) revert UnknownGate();

        uint256 net = 0;
        if (budget > 0) {
            IERC20(rewardToken).safeTransferFrom(msg.sender, address(this), budget);
            uint256 fee = (budget * protocolFeeBps) / 10_000;
            if (fee > 0) IERC20(rewardToken).safeTransfer(treasury, fee);
            net = budget - fee;
        }
        campaigns[campaignId] = Campaign({
            partner: msg.sender,
            rewardToken: rewardToken,
            totalDeposited: budget,
            remainingBalance: net,
            rewardMode: RewardMode(rewardMode),
            accessGateId: accessGateId,
            merkleRoot: bytes32(0),
            claimStart: claimStart,
            claimEnd: claimEnd,
            paused: false
        });
        emit CampaignCreated(campaignId, msg.sender, rewardMode, accessGateId, budget);
    }

    /// @notice Locks the verified recipient list (set once).
    function setCampaignAllocationRoot(bytes32 campaignId, bytes32 allocationRoot) external {
        Campaign storage c = _own(campaignId);
        if (c.merkleRoot != bytes32(0)) revert RootAlreadySet();
        c.merkleRoot = allocationRoot;
        emit AllocationRootSet(campaignId, allocationRoot);
    }

    function setPaused(bytes32 campaignId, bool paused) external {
        _own(campaignId).paused = paused;
        emit CampaignPaused(campaignId, paused);
    }

    /// @param amount allocation in the leaf; 0 for pure allowlist registration (no root needed).
    function claimAllocation(bytes32 campaignId, uint256 amount, bytes32[] calldata proof) external nonReentrant {
        Campaign storage c = campaigns[campaignId];
        if (c.partner == address(0)) revert UnknownCampaign();
        if (c.paused) revert Paused();
        if (block.timestamp < c.claimStart || block.timestamp > c.claimEnd) revert ClaimWindowClosed();
        if (!accessGate.hasAccess(c.accessGateId, msg.sender)) revert NoAccess();
        if (claimed[campaignId][msg.sender]) revert AlreadyClaimed();

        if (c.merkleRoot != bytes32(0)) {
            bytes32 leaf = keccak256(abi.encode(campaignId, msg.sender, amount));
            if (!MerkleProof.verifyCalldata(proof, c.merkleRoot, leaf)) revert InvalidProof();
        } else if (amount != 0) {
            revert InvalidProof();
        }

        claimed[campaignId][msg.sender] = true;
        if (amount > 0) {
            c.remainingBalance -= amount;
            IERC20(c.rewardToken).safeTransfer(msg.sender, amount);
        }
        emit AllocationClaimed(campaignId, msg.sender, amount);
    }

    function withdrawUnclaimed(bytes32 campaignId) external nonReentrant {
        Campaign storage c = _own(campaignId);
        if (block.timestamp <= uint256(c.claimEnd) + WITHDRAW_GRACE) revert TooEarly();
        uint256 amt = c.remainingBalance;
        c.remainingBalance = 0;
        if (amt > 0) IERC20(c.rewardToken).safeTransfer(c.partner, amt);
        emit UnclaimedWithdrawn(campaignId, c.partner, amt);
    }

    function _own(bytes32 campaignId) internal view returns (Campaign storage c) {
        c = campaigns[campaignId];
        if (c.partner == address(0)) revert UnknownCampaign();
        if (c.partner != msg.sender) revert NotPartner();
    }
}
