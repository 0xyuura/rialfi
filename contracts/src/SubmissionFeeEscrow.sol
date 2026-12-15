// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IDailyCheckIn, IRloToken, RloTransfer} from "./RialFiTypes.sol";

/// @title SubmissionFeeEscrow (blueprint §5.3) — quality-refundable $RLO deposit
/// @notice Pass all 4 gates → 80% back to the creator, 20% treasury (AI inference).
///         Gate fail / AI slop / prompt injection → 50% burned, 50% dispute & treasury pool.
///         Duplicates are rejected off-chain BEFORE this contract is touched; first submission uses a free voucher.
contract SubmissionFeeEscrow is AccessControl, ReentrancyGuard {
    using RloTransfer for IRloToken;

    bytes32 public constant SCORER_ATTESTOR = keccak256("SCORER_ATTESTOR");

    enum Status {
        NONE,
        HELD,
        REFUNDED,
        SLASHED,
        RECLAIMED
    }

    struct Deposit {
        address creator;
        uint128 amount;
        Status status;
        uint64 createdAt;
    }

    IRloToken public immutable rlo;
    IDailyCheckIn public immutable checkIn;
    address public treasury;
    address public disputeAndTreasuryPool;
    uint256 public baseSubmitFeeRlo;
    uint16 public passRefundBps = 8000;
    uint16 public slopBurnBps = 5000;
    uint16 public boostedDiscountBps = 5000;
    uint64 public settleTimeout = 7 days;

    mapping(bytes32 => Deposit) public deposits;

    error AlreadyDeposited();
    error FeeAboveMax();
    error NotHeld();
    error NotCreator();
    error TooEarly();
    error BadBps();

    event SubmissionDeposited(bytes32 indexed submissionHash, address indexed creator, uint256 amount);
    event SubmissionSettled(bytes32 indexed submissionHash, bool passedGates, uint256 refundedAmount, uint256 burnedAmount);
    event SubmissionReclaimed(bytes32 indexed submissionHash, address indexed creator, uint256 amount);

    constructor(
        address admin,
        address scorer,
        IRloToken rlo_,
        IDailyCheckIn checkIn_,
        address treasury_,
        address pool_,
        uint256 baseFee
    ) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(SCORER_ATTESTOR, scorer);
        rlo = rlo_;
        checkIn = checkIn_;
        treasury = treasury_;
        disputeAndTreasuryPool = pool_;
        baseSubmitFeeRlo = baseFee;
    }

    function setParams(uint256 baseFee, uint16 refundBps, uint16 burnBps, uint16 discountBps, uint64 timeout)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (refundBps > 10_000 || burnBps > 10_000 || discountBps > 10_000) revert BadBps();
        baseSubmitFeeRlo = baseFee;
        passRefundBps = refundBps;
        slopBurnBps = burnBps;
        boostedDiscountBps = discountBps;
        settleTimeout = timeout;
    }

    /// @notice Deposit required right now for `creator` (50% off after a boosted check-in today).
    function quoteFee(address creator) public view returns (uint256) {
        if (checkIn.checkedInBoostedToday(creator, checkIn.today())) {
            return (baseSubmitFeeRlo * (10_000 - boostedDiscountBps)) / 10_000;
        }
        return baseSubmitFeeRlo;
    }

    /// @param maxFee slippage guard: the creator never pays more than what the pre-flight showed.
    function depositForSubmission(bytes32 submissionHash, uint256 maxFee) public nonReentrant {
        if (deposits[submissionHash].status != Status.NONE) revert AlreadyDeposited();
        uint256 fee = quoteFee(msg.sender);
        if (fee > maxFee) revert FeeAboveMax();
        deposits[submissionHash] = Deposit(msg.sender, SafeCast.toUint128(fee), Status.HELD, uint64(block.timestamp));
        rlo.pull(msg.sender, address(this), fee);
        emit SubmissionDeposited(submissionHash, msg.sender, fee);
    }

    /// @notice One signature, one transaction (EIP-2612 permit) — no separate "Approve" popup for beginners.
    function depositForSubmissionWithPermit(
        bytes32 submissionHash,
        uint256 maxFee,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        try rlo.permit(msg.sender, address(this), maxFee, deadline, v, r, s) {} catch {}
        depositForSubmission(submissionHash, maxFee);
    }

    function settleSubmissionDeposit(bytes32 submissionHash, bool passedGates)
        external
        onlyRole(SCORER_ATTESTOR)
        nonReentrant
    {
        Deposit storage d = deposits[submissionHash];
        if (d.status != Status.HELD) revert NotHeld();
        uint256 amount = d.amount;
        if (passedGates) {
            d.status = Status.REFUNDED;
            uint256 refund = (amount * passRefundBps) / 10_000;
            rlo.send(d.creator, refund);
            rlo.send(treasury, amount - refund);
            emit SubmissionSettled(submissionHash, true, refund, 0);
        } else {
            d.status = Status.SLASHED;
            uint256 burned = (amount * slopBurnBps) / 10_000;
            rlo.burn(burned);
            rlo.send(disputeAndTreasuryPool, amount - burned);
            emit SubmissionSettled(submissionHash, false, 0, burned);
        }
    }

    /// @notice Liveness: if scoring never settles, the creator gets 100% back after the timeout.
    function reclaimStale(bytes32 submissionHash) external nonReentrant {
        Deposit storage d = deposits[submissionHash];
        if (d.status != Status.HELD) revert NotHeld();
        if (d.creator != msg.sender) revert NotCreator();
        if (block.timestamp < d.createdAt + settleTimeout) revert TooEarly();
        d.status = Status.RECLAIMED;
        rlo.send(d.creator, d.amount);
        emit SubmissionReclaimed(submissionHash, d.creator, d.amount);
    }
}
