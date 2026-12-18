// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {RloToken} from "../src/RloToken.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {EpochScoreRoot} from "../src/EpochScoreRoot.sol";
import {ReputationPassport} from "../src/ReputationPassport.sol";
import {AccessGate} from "../src/AccessGate.sol";
import {CampaignVault} from "../src/CampaignVault.sol";
import {DisputeModule} from "../src/DisputeModule.sol";
import {DailyCheckIn} from "../src/DailyCheckIn.sol";
import {SubmissionFeeEscrow} from "../src/SubmissionFeeEscrow.sol";
import {IRloToken, IEpochScoreRoot, IReputationPassport, IAccessGate, IDailyCheckIn} from "../src/RialFiTypes.sol";

/// Deploys the full RialFi suite and writes deployments/<chainId>.json for the API & web app.
/// env: PRIVATE_KEY (deployer/admin), SCORER_ADDRESS (API scorer/attestor key), TREASURY_ADDRESS, POOL_ADDRESS (optional)
contract Deploy is Script {
    uint256 constant ONE = 1e18;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address admin = vm.addr(pk);
        address scorer = vm.envOr("SCORER_ADDRESS", admin);
        address treasury = vm.envOr("TREASURY_ADDRESS", admin);
        address pool = vm.envOr("POOL_ADDRESS", treasury);

        vm.startBroadcast(pk);
        RloToken rlo = new RloToken("Rialo", "RLO", admin, admin, 1_000_000_000 * ONE, 100_000_000 * ONE);
        IdentityRegistry identity = new IdentityRegistry(admin, scorer);
        EpochScoreRoot root = new EpochScoreRoot(admin, scorer);
        ReputationPassport passport = new ReputationPassport(IEpochScoreRoot(address(root)));
        AccessGate gate = new AccessGate(IReputationPassport(address(passport)), IEpochScoreRoot(address(root)));
        CampaignVault vault = new CampaignVault(admin, IAccessGate(address(gate)), treasury, 300);
        DisputeModule dispute =
            new DisputeModule(admin, IRloToken(address(rlo)), IEpochScoreRoot(address(root)), treasury, 10 * ONE);
        DailyCheckIn checkin = new DailyCheckIn(admin, IRloToken(address(rlo)), treasury, pool, ONE);
        SubmissionFeeEscrow escrow = new SubmissionFeeEscrow(
            admin, scorer, IRloToken(address(rlo)), IDailyCheckIn(address(checkin)), treasury, pool, 5 * ONE
        );

        root.grantRole(root.DISPUTE_MODULE_ROLE(), address(dispute));
        checkin.grantRole(checkin.ATTESTOR_ROLE(), scorer);
        dispute.grantRole(dispute.RESOLVER_ROLE(), scorer);

        // Dev/testnet only: fund the scorer key so the API faucet can hand out test $RLO.
        uint256 faucetFund = vm.envOr("FAUCET_FUND", uint256(0));
        if (faucetFund > 0) require(rlo.transfer(scorer, faucetFund), "fund");

        // Optional: mirror the seeded partner gates (ids 1..3, same thresholds as apps/api seed).
        if (vm.envOr("SEED_GATES", false)) {
            gate.createGate(AccessGate.GateConfig(1, 100, 0, 0, 0, 0, true));
            gate.createGate(AccessGate.GateConfig(3, 500, 0, 0, 0, 100, true));
            gate.createGate(AccessGate.GateConfig(4, 700, 5000, 0, 0, 20, true));
        }
        vm.stopBroadcast();

        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "RloToken", address(rlo));
        vm.serializeAddress(k, "IdentityRegistry", address(identity));
        vm.serializeAddress(k, "EpochScoreRoot", address(root));
        vm.serializeAddress(k, "ReputationPassport", address(passport));
        vm.serializeAddress(k, "AccessGate", address(gate));
        vm.serializeAddress(k, "CampaignVault", address(vault));
        vm.serializeAddress(k, "DisputeModule", address(dispute));
        vm.serializeAddress(k, "DailyCheckIn", address(checkin));
        vm.serializeAddress(k, "Treasury", treasury);
        string memory json = vm.serializeAddress(k, "SubmissionFeeEscrow", address(escrow));
        vm.writeJson(json, string.concat("./deployments/", vm.toString(block.chainid), ".json"));
        console2.log("RialFi deployed. RLO:", address(rlo));
    }
}
