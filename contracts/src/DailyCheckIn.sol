// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IRloToken, RloTransfer} from "./RialFiTypes.sol";

/// @title DailyCheckIn (blueprint §5.2)
/// @notice 1 check-in per UTC day. Boosted check-ins lock a micro-stake of $RLO (held until the 7-day milestone),
///         unlock a 50% submit-fee discount for the day and the Rest Day shield (1 missed day per 14 days).
///         Free signature check-ins are recorded on-chain by the attestor so the on-chain streak stays continuous.
contract DailyCheckIn is AccessControl, ReentrancyGuard {
    using RloTransfer for IRloToken;

    bytes32 public constant ATTESTOR_ROLE = keccak256("ATTESTOR_ROLE");
    uint32 public constant REST_DAY_COOLDOWN = 14;

    struct UserState {
        uint32 lastCheckInDay;
        uint32 streakCount;
        uint32 lastRestDay;
        bool restUsedEver;
        uint256 heldStake;
    }

    IRloToken public immutable rlo;
    address public treasury;
    address public communityPool;
    uint256 public minStake;
    uint16 public milestoneRefundBps = 10_000; // day-7: 100% of the held weekly stake back (governance: ≥ 8000)
    uint16 public forfeitPoolBps = 8000; // broken streak: 80% community pool, 20% treasury

    mapping(address => UserState) public users;
    mapping(address => mapping(uint32 => bool)) public checkedInBoostedToday;

    error AlreadyCheckedIn();
    error StakeTooLow();
    error NotMilestone();
    error NothingToClaim();
    error StreakNotBroken();
    error BadDay();
    error BadBps();

    event CheckedIn(address indexed user, uint32 indexed utcDay, uint32 streakCount, uint256 rloAmount);
    event RestDayUsed(address indexed user, uint32 indexed restDay);
    event StreakMilestoneClaimed(address indexed user, uint32 streakCount, uint256 refundedRlo);
    event StakeForfeited(address indexed user, uint256 toPool, uint256 toTreasury);

    constructor(address admin, IRloToken rlo_, address treasury_, address pool_, uint256 minStake_) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ATTESTOR_ROLE, admin);
        rlo = rlo_;
        treasury = treasury_;
        communityPool = pool_;
        minStake = minStake_;
    }

    function setParams(uint256 minStake_, uint16 refundBps, uint16 poolBps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (refundBps < 8000 || refundBps > 10_000 || poolBps > 10_000) revert BadBps();
        minStake = minStake_;
        milestoneRefundBps = refundBps;
        forfeitPoolBps = poolBps;
    }

    function today() public view returns (uint32) {
        return uint32(block.timestamp / 1 days);
    }

    function restDayAvailable(address user, uint32 day) public view returns (bool) {
        UserState storage u = users[user];
        return !u.restUsedEver || day - u.lastRestDay >= REST_DAY_COOLDOWN;
    }

    function checkInWithRlo(uint256 stakeAmount) external nonReentrant {
        _boosted(msg.sender, stakeAmount);
    }

    /// @notice Single-signature UX: EIP-2612 permit + check-in in one transaction.
    function checkInWithRloPermit(uint256 stakeAmount, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external
        nonReentrant
    {
        try rlo.permit(msg.sender, address(this), stakeAmount, deadline, v, r, s) {} catch {}
        _boosted(msg.sender, stakeAmount);
    }

    function _boosted(address user, uint256 amount) internal {
        if (amount < minStake) revert StakeTooLow();
        uint32 d = today();
        if (checkedInBoostedToday[user][d]) revert AlreadyCheckedIn();
        UserState storage u = users[user];
        // Same-day upgrade: a free check-in already synced by the attestor keeps its streak count;
        // the stake still unlocks today's discount + shield (mirrors the API's free→boosted upgrade).
        uint32 streak = (u.streakCount != 0 && u.lastCheckInDay == d) ? u.streakCount : _advance(user, d);
        rlo.pull(user, address(this), amount);
        users[user].heldStake += amount;
        checkedInBoostedToday[user][d] = true;
        emit CheckedIn(user, d, streak, amount);
    }

    /// @notice Records free signature check-ins together (off-chain attestation). `day` may be today or yesterday.
    function recordFreeCheckIns(address[] calldata accounts, uint32 day) external onlyRole(ATTESTOR_ROLE) nonReentrant {
        uint32 t = today();
        if (day > t || day + 1 < t) revert BadDay();
        for (uint256 i = 0; i < accounts.length; i++) {
            UserState storage u = users[accounts[i]];
            if (u.streakCount != 0 && day <= u.lastCheckInDay) continue; // idempotent
            uint32 streak = _advance(accounts[i], day);
            emit CheckedIn(accounts[i], day, streak, 0);
        }
    }

    function _advance(address user, uint32 d) internal returns (uint32 streak) {
        UserState storage u = users[user];
        if (u.streakCount == 0) {
            streak = 1;
        } else {
            if (d <= u.lastCheckInDay) revert AlreadyCheckedIn();
            uint32 gap = d - u.lastCheckInDay;
            if (gap == 1) {
                streak = u.streakCount + 1;
            } else if (gap == 2 && restDayAvailable(user, d)) {
                streak = u.streakCount + 1;
                u.restUsedEver = true;
                u.lastRestDay = d - 1;
                emit RestDayUsed(user, d - 1);
            } else {
                _forfeit(user);
                streak = 1;
            }
        }
        u.lastCheckInDay = d;
        u.streakCount = streak;
    }

    function claimWeeklyStreakRefund() external nonReentrant {
        UserState storage u = users[msg.sender];
        if (u.streakCount == 0 || u.streakCount % 7 != 0 || u.lastCheckInDay + 1 < today()) revert NotMilestone();
        uint256 held = u.heldStake;
        if (held == 0) revert NothingToClaim();
        u.heldStake = 0;
        uint256 refund = (held * milestoneRefundBps) / 10_000;
        if (held > refund) rlo.send(treasury, held - refund);
        rlo.send(msg.sender, refund);
        emit StreakMilestoneClaimed(msg.sender, u.streakCount, refund);
    }

    /// @notice Anyone may settle the held stake of a streak that can no longer be rescued.
    function forfeitBrokenStreak(address user) external nonReentrant {
        UserState storage u = users[user];
        uint32 t = today();
        uint32 gap = t - u.lastCheckInDay;
        bool rescuable = gap <= 1 || (gap == 2 && restDayAvailable(user, t));
        if (u.streakCount == 0 || rescuable) revert StreakNotBroken();
        _forfeit(user);
        u.streakCount = 0;
    }

    function _forfeit(address user) internal {
        UserState storage u = users[user];
        uint256 held = u.heldStake;
        if (held == 0) return;
        u.heldStake = 0;
        uint256 toPool = (held * forfeitPoolBps) / 10_000;
        rlo.send(communityPool, toPool);
        rlo.send(treasury, held - toPool);
        emit StakeForfeited(user, toPool, held - toPool);
    }

    function streakOf(address user) external view returns (uint32) {
        return users[user].streakCount;
    }
}
