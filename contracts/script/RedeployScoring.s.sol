// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {ScoreRoot} from "../src/ScoreRoot.sol";
import {ReputationPassport} from "../src/ReputationPassport.sol";
import {AccessGate} from "../src/AccessGate.sol";
import {CampaignVault} from "../src/CampaignVault.sol";
import {DisputeModule} from "../src/DisputeModule.sol";
import {IRloToken, IScoreRoot, IReputationPassport, IAccessGate} from "../src/RialFiTypes.sol";

/// Replaces only the scoring contracts (ScoreRoot, ReputationPassport, AccessGate, CampaignVault, DisputeModule)
/// on a chain that already runs RialFi, keeping RloToken, IdentityRegistry, DailyCheckIn and SubmissionFeeEscrow.
/// Reads and rewrites deployments/<chainId>.json. Passports and gates from the old contracts are not carried over.
/// env: PRIVATE_KEY (deployer/admin), SCORER_ADDRESS, SEED_GATES (optional)
contract RedeployScoring is Script {
    uint256 constant ONE = 1e18;

    struct Kept {
        address rlo;
        address identity;
        address checkin;
        address escrow;
        address treasury;
    }

    struct Fresh {
        address root;
        address passport;
        address gate;
        address vault;
        address dispute;
    }

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address scorer = vm.envOr("SCORER_ADDRESS", vm.addr(pk));
        string memory path = string.concat("./deployments/", vm.toString(block.chainid), ".json");
        Kept memory kept = _readKept(path);

        vm.startBroadcast(pk);
        Fresh memory fresh = _deploy(vm.addr(pk), scorer, kept);
        vm.stopBroadcast();

        _write(path, kept, fresh);
        console2.log("Scoring contracts redeployed. ScoreRoot:", fresh.root);
    }

    function _readKept(string memory path) internal view returns (Kept memory k) {
        string memory prev = vm.readFile(path);
        k.rlo = vm.parseJsonAddress(prev, ".RloToken");
        k.identity = vm.parseJsonAddress(prev, ".IdentityRegistry");
        k.checkin = vm.parseJsonAddress(prev, ".DailyCheckIn");
        k.escrow = vm.parseJsonAddress(prev, ".SubmissionFeeEscrow");
        k.treasury = vm.parseJsonAddress(prev, ".Treasury");
    }

    function _deploy(address admin, address scorer, Kept memory kept) internal returns (Fresh memory f) {
        ScoreRoot root = new ScoreRoot(admin, scorer);
        ReputationPassport passport = new ReputationPassport(IScoreRoot(address(root)));
        AccessGate gate = new AccessGate(IReputationPassport(address(passport)), IScoreRoot(address(root)));
        CampaignVault vault = new CampaignVault(admin, IAccessGate(address(gate)), kept.treasury, 300);
        DisputeModule dispute =
            new DisputeModule(admin, IRloToken(kept.rlo), IScoreRoot(address(root)), kept.treasury, 10 * ONE);

        root.grantRole(root.DISPUTE_MODULE_ROLE(), address(dispute));
        dispute.grantRole(dispute.RESOLVER_ROLE(), scorer);

        if (vm.envOr("SEED_GATES", false)) {
            gate.createGate(AccessGate.GateConfig(1, 100, 0, 0, 0, true));
            gate.createGate(AccessGate.GateConfig(3, 500, 0, 0, 100, true));
            gate.createGate(AccessGate.GateConfig(4, 700, 5000, 0, 20, true));
        }
        f = Fresh(address(root), address(passport), address(gate), address(vault), address(dispute));
    }

    function _write(string memory path, Kept memory kept, Fresh memory fresh) internal {
        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "RloToken", kept.rlo);
        vm.serializeAddress(k, "IdentityRegistry", kept.identity);
        vm.serializeAddress(k, "ScoreRoot", fresh.root);
        vm.serializeAddress(k, "ReputationPassport", fresh.passport);
        vm.serializeAddress(k, "AccessGate", fresh.gate);
        vm.serializeAddress(k, "CampaignVault", fresh.vault);
        vm.serializeAddress(k, "DisputeModule", fresh.dispute);
        vm.serializeAddress(k, "DailyCheckIn", kept.checkin);
        vm.serializeAddress(k, "Treasury", kept.treasury);
        string memory json = vm.serializeAddress(k, "SubmissionFeeEscrow", kept.escrow);
        vm.writeJson(json, path);
    }
}
