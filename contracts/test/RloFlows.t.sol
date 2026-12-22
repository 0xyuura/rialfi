// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RialFiBase} from "./Base.t.sol";
import {DailyCheckIn} from "../src/DailyCheckIn.sol";
import {SubmissionFeeEscrow} from "../src/SubmissionFeeEscrow.sol";

/// $RLO: Daily Check-In (boosted / free sync / rest day / milestones) + quality-refundable deposit.
contract RloFlowsTest is RialFiBase {
    bytes32 constant SUB = keccak256("alice:x_manual:1868");

    function setUp() public override {
        super.setUp();
        vm.startPrank(alice);
        rlo.approve(address(checkin), type(uint256).max);
        rlo.approve(address(escrow), type(uint256).max);
        vm.stopPrank();
    }

    function _nextDay() internal {
        vm.warp(block.timestamp + 1 days);
    }

    // ---------------- Escrow ----------------
    function test_passRefunds80_treasury20() public {
        vm.prank(alice);
        escrow.depositForSubmission(SUB, 5 * ONE);
        uint256 a0 = rlo.balanceOf(alice);
        vm.prank(scorer);
        escrow.settleSubmissionDeposit(SUB, true);
        assertEq(rlo.balanceOf(alice) - a0, 4 * ONE);
        assertEq(rlo.balanceOf(treasury), 1 * ONE);
        assertEq(rlo.balanceOf(address(escrow)), 0);
    }

    function test_slopBurns50_pool50() public {
        vm.prank(alice);
        escrow.depositForSubmission(SUB, 5 * ONE);
        uint256 supply0 = rlo.totalSupply();
        vm.prank(scorer);
        escrow.settleSubmissionDeposit(SUB, false);
        assertEq(supply0 - rlo.totalSupply(), 2.5e18);
        assertEq(rlo.balanceOf(pool), 2.5e18);
        vm.prank(scorer);
        vm.expectRevert(SubmissionFeeEscrow.NotHeld.selector);
        escrow.settleSubmissionDeposit(SUB, true);
    }

    function test_depositGuards() public {
        vm.prank(alice);
        vm.expectRevert(SubmissionFeeEscrow.FeeAboveMax.selector);
        escrow.depositForSubmission(SUB, 4 * ONE);
        vm.prank(alice);
        escrow.depositForSubmission(SUB, 5 * ONE);
        vm.prank(alice);
        vm.expectRevert(SubmissionFeeEscrow.AlreadyDeposited.selector);
        escrow.depositForSubmission(SUB, 5 * ONE);
        vm.prank(alice);
        vm.expectRevert();
        escrow.settleSubmissionDeposit(SUB, true); // only SCORER_ATTESTOR
    }

    function test_reclaimStaleAfterTimeout() public {
        vm.prank(alice);
        escrow.depositForSubmission(SUB, 5 * ONE);
        vm.prank(alice);
        vm.expectRevert(SubmissionFeeEscrow.TooEarly.selector);
        escrow.reclaimStale(SUB);
        vm.warp(block.timestamp + 7 days);
        vm.prank(bob);
        vm.expectRevert(SubmissionFeeEscrow.NotCreator.selector);
        escrow.reclaimStale(SUB);
        uint256 a0 = rlo.balanceOf(alice);
        vm.prank(alice);
        escrow.reclaimStale(SUB);
        assertEq(rlo.balanceOf(alice) - a0, 5 * ONE);
    }

    function test_singleTxPermitDeposit() public {
        (address dana, uint256 danaKey) = makeAddrAndKey("dana");
        vm.prank(admin);
        assertTrue(rlo.transfer(dana, 10 * ONE));
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _permitSig(danaKey, dana, address(escrow), 5 * ONE, deadline);
        vm.prank(dana); // no prior approve
        escrow.depositForSubmissionWithPermit(SUB, 5 * ONE, deadline, v, r, s);
        (address creator, uint128 amount,,) = escrow.deposits(SUB);
        assertEq(creator, dana);
        assertEq(amount, 5 * ONE);
    }

    function testFuzz_settlementConservesValue(uint96 fee, bool passed) public {
        vm.assume(fee > 0 && fee <= 500 * ONE);
        vm.prank(admin);
        escrow.setParams(fee, 8000, 5000, 5000, 7 days);
        vm.prank(alice);
        escrow.depositForSubmission(SUB, fee);
        uint256 supply0 = rlo.totalSupply();
        uint256 a0 = rlo.balanceOf(alice);
        vm.prank(scorer);
        escrow.settleSubmissionDeposit(SUB, passed);
        uint256 out = (rlo.balanceOf(alice) - a0) + rlo.balanceOf(treasury) + rlo.balanceOf(pool) + (supply0 - rlo.totalSupply());
        assertEq(out, fee);
        assertEq(rlo.balanceOf(address(escrow)), 0);
    }

    // ---------------- Daily Check-In ----------------
    function test_boostedCheckInHalvesSubmitFee() public {
        assertEq(escrow.quoteFee(alice), 5 * ONE);
        vm.prank(alice);
        checkin.checkInWithRlo(ONE);
        assertEq(escrow.quoteFee(alice), 2.5e18);
        vm.prank(alice);
        vm.expectRevert(DailyCheckIn.AlreadyCheckedIn.selector);
        checkin.checkInWithRlo(ONE);
        vm.prank(alice);
        escrow.depositForSubmission(SUB, 2.5e18);
        _nextDay();
        assertEq(escrow.quoteFee(alice), 5 * ONE); // discount is for that UTC day only
    }

    function test_stakeTooLow() public {
        vm.prank(alice);
        vm.expectRevert(DailyCheckIn.StakeTooLow.selector);
        checkin.checkInWithRlo(ONE - 1);
    }

    function test_sevenDayMilestoneRefundsHeldStake() public {
        uint256 a0 = rlo.balanceOf(alice);
        for (uint256 i = 0; i < 7; i++) {
            vm.prank(alice);
            checkin.checkInWithRlo(ONE);
            if (i == 5) {
                vm.prank(alice);
                vm.expectRevert(DailyCheckIn.NotMilestone.selector);
                checkin.claimWeeklyStreakRefund();
            }
            if (i < 6) _nextDay();
        }
        assertEq(checkin.streakOf(alice), 7);
        vm.prank(alice);
        checkin.claimWeeklyStreakRefund();
        assertEq(rlo.balanceOf(alice), a0); // 100% of the week's stake back
        vm.prank(alice);
        vm.expectRevert(DailyCheckIn.NothingToClaim.selector);
        checkin.claimWeeklyStreakRefund();
    }

    function test_restDayGraceThenCooldown() public {
        vm.prank(alice);
        checkin.checkInWithRlo(ONE);
        _nextDay();
        _nextDay(); // missed one day
        vm.prank(alice);
        checkin.checkInWithRlo(ONE);
        assertEq(checkin.streakOf(alice), 2); // rest day used
        _nextDay();
        _nextDay(); // missed again within 14 days → reset + forfeit held stake 80/20
        vm.prank(alice);
        checkin.checkInWithRlo(ONE);
        assertEq(checkin.streakOf(alice), 1);
        assertEq(rlo.balanceOf(pool), 1.6e18);
        assertEq(rlo.balanceOf(treasury), 0.4e18);
    }

    function test_freeCheckInsRecordedTogether_keepStreak() public {
        address[] memory who = new address[](1);
        who[0] = alice;
        vm.prank(alice);
        checkin.checkInWithRlo(ONE); // day 1 boosted
        _nextDay();
        uint32 d = checkin.today();
        vm.prank(admin);
        checkin.recordFreeCheckIns(who, d); // day 2 free (synced)
        vm.prank(admin);
        checkin.recordFreeCheckIns(who, d); // idempotent
        assertEq(checkin.streakOf(alice), 2);
        assertFalse(checkin.checkedInBoostedToday(alice, d));
        vm.prank(alice);
        vm.expectRevert();
        checkin.recordFreeCheckIns(who, d);
    }

    function test_sameDayUpgradeFromSyncedFreeCheckIn() public {
        address[] memory who = new address[](1);
        who[0] = alice;
        uint32 d = checkin.today();
        vm.prank(admin);
        checkin.recordFreeCheckIns(who, d); // free check-in synced first
        assertEq(escrow.quoteFee(alice), 5 * ONE);
        vm.prank(alice);
        checkin.checkInWithRlo(ONE); // upgrade, not a second check-in
        assertEq(checkin.streakOf(alice), 1);
        assertTrue(checkin.checkedInBoostedToday(alice, d));
        assertEq(escrow.quoteFee(alice), 2.5e18);
        vm.prank(alice);
        vm.expectRevert(DailyCheckIn.AlreadyCheckedIn.selector);
        checkin.checkInWithRlo(ONE); // but only one boost per day
        _nextDay();
        vm.prank(alice);
        checkin.checkInWithRlo(ONE);
        assertEq(checkin.streakOf(alice), 2);
    }

    function test_forfeitBrokenStreakPermissionless() public {
        vm.prank(alice);
        checkin.checkInWithRlo(2 * ONE);
        vm.expectRevert(DailyCheckIn.StreakNotBroken.selector);
        checkin.forfeitBrokenStreak(alice);
        vm.warp(block.timestamp + 3 days);
        checkin.forfeitBrokenStreak(alice);
        assertEq(checkin.streakOf(alice), 0);
        assertEq(rlo.balanceOf(pool) + rlo.balanceOf(treasury), 2 * ONE);
    }

    function test_permitCheckIn() public {
        (address dana, uint256 danaKey) = makeAddrAndKey("dana");
        vm.prank(admin);
        assertTrue(rlo.transfer(dana, 10 * ONE));
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _permitSig(danaKey, dana, address(checkin), ONE, deadline);
        vm.prank(dana);
        checkin.checkInWithRloPermit(ONE, deadline, v, r, s);
        assertTrue(checkin.checkedInBoostedToday(dana, checkin.today()));
    }

    function test_tokenCapAndMinterRole() public {
        vm.expectRevert();
        rlo.mint(alice, 1);
        vm.startPrank(admin);
        rlo.grantRole(rlo.MINTER_ROLE(), admin);
        rlo.mint(alice, 1);
        vm.expectRevert();
        rlo.mint(alice, 1_000_000_000 * ONE);
        vm.stopPrank();
    }
}
