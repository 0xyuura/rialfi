// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IScoreRoot, LeafData, PassportData} from "./RialFiTypes.sol";

/// @title ReputationPassport — soulbound reputation credential (spec §6.3, ERC-5192 "locked")
contract ReputationPassport is ERC721 {
    using Strings for uint256;

    IScoreRoot public immutable scoreRoot;
    uint256 public nextTokenId = 1;

    mapping(address => uint256) public passportOf;
    mapping(uint256 => PassportData) public passportData;

    error ErrSoulboundNonTransferable();
    error NotFinalized();
    error StaleSnapshot();
    error InvalidProof();
    error TierTooLowToMint();

    event PassportMinted(address indexed creator, uint256 indexed tokenId, uint64 asOf, uint8 tier, uint16 repTotal);
    event PassportSynced(
        address indexed creator, uint256 indexed tokenId, uint64 asOf, uint8 oldTier, uint8 newTier, uint16 repTotal
    );
    /// ERC-5192
    event Locked(uint256 tokenId);

    constructor(IScoreRoot root) ERC721("RialFi Reputation Passport", "RIALFI-PASS") {
        scoreRoot = root;
    }

    /// @notice Permissionless: anyone may relay a leaf from a finalized snapshot; the data always lands on
    ///         `leaf.creator`. A passport only moves forward in time (`leaf.asOf` must be newer).
    function mintOrSyncPassport(bytes32 root, LeafData calldata leaf, bytes32[] calldata proof) external {
        if (!scoreRoot.isFinalized(root)) revert NotFinalized();
        if (!scoreRoot.verifyLeaf(root, leaf, proof)) revert InvalidProof();

        uint256 tokenId = passportOf[leaf.creator];
        PassportData memory next = PassportData({
            lastAsOf: leaf.asOf,
            repTotal: leaf.repTotal,
            repSocial: leaf.repSocial,
            repOnchain: leaf.repOnchain,
            repTrust: leaf.repTrust,
            tier: leaf.tier,
            peakTier: leaf.tier,
            updatedAt: uint64(block.timestamp)
        });

        if (tokenId == 0) {
            if (leaf.tier < 1) revert TierTooLowToMint();
            tokenId = nextTokenId++;
            passportOf[leaf.creator] = tokenId;
            passportData[tokenId] = next;
            _safeMint(leaf.creator, tokenId);
            emit Locked(tokenId);
            emit PassportMinted(leaf.creator, tokenId, leaf.asOf, leaf.tier, leaf.repTotal);
        } else {
            PassportData storage cur = passportData[tokenId];
            if (leaf.asOf <= cur.lastAsOf) revert StaleSnapshot();
            uint8 oldTier = cur.tier;
            next.peakTier = cur.peakTier > leaf.tier ? cur.peakTier : leaf.tier;
            passportData[tokenId] = next;
            emit PassportSynced(leaf.creator, tokenId, leaf.asOf, oldTier, leaf.tier, leaf.repTotal);
        }
    }

    function getPassport(address creator) external view returns (PassportData memory) {
        return passportData[passportOf[creator]];
    }

    function locked(uint256 tokenId) external view returns (bool) {
        _requireOwned(tokenId);
        return true;
    }

    // ---- Soulbound invariant ----
    function transferFrom(address, address, uint256) public pure override {
        revert ErrSoulboundNonTransferable();
    }

    function safeTransferFrom(address, address, uint256, bytes memory) public pure override {
        revert ErrSoulboundNonTransferable();
    }

    function approve(address, uint256) public pure override {
        revert ErrSoulboundNonTransferable();
    }

    function setApprovalForAll(address, bool) public pure override {
        revert ErrSoulboundNonTransferable();
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) revert ErrSoulboundNonTransferable();
        return super._update(to, tokenId, auth);
    }

    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        return interfaceId == 0xb45a3c0e || super.supportsInterface(interfaceId);
    }

    // ---- Dynamic on-chain metadata ----
    function _tierName(uint8 t) internal pure returns (string memory) {
        if (t == 6) return "Legend";
        if (t == 5) return "Sapphire";
        if (t == 4) return "Emerald";
        if (t == 3) return "Gold";
        if (t == 2) return "Silver";
        if (t == 1) return "Stone";
        return "Unverified";
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        PassportData memory p = passportData[tokenId];
        string memory tier = _tierName(p.tier);
        string memory svg = string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250"><rect width="400" height="250" rx="20" fill="#FAF9F6"/>',
            '<rect x="0" y="0" width="400" height="8" fill="#1F4FFF"/><text x="24" y="56" font-family="sans-serif" font-size="14" fill="#5B6470">RialFi Reputation Passport</text>',
            '<text x="24" y="104" font-family="sans-serif" font-size="36" font-weight="700" fill="#0F1419">',
            tier,
            '</text><text x="24" y="150" font-family="monospace" font-size="18" fill="#0F1419">Score ',
            uint256(p.repTotal).toString(),
            "/1000</text>",
            '<text x="24" y="210" font-family="monospace" font-size="12" fill="#5B6470">Social ',
            uint256(p.repSocial).toString(),
            " | On-chain ",
            uint256(p.repOnchain).toString(),
            " | Trust ",
            uint256(p.repTrust).toString(),
            "</text></svg>"
        );
        string memory json = string.concat(
            '{"name":"RialFi Passport #',
            tokenId.toString(),
            '","description":"Soulbound reputation credential for the Rialo ecosystem.","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(svg)),
            '","attributes":[{"trait_type":"Tier","value":"',
            tier,
            '"},{"trait_type":"Score","value":',
            uint256(p.repTotal).toString(),
            '},{"display_type":"date","trait_type":"As of","value":',
            uint256(p.lastAsOf).toString(),
            '},{"trait_type":"Peak Tier","value":"',
            _tierName(p.peakTier),
            '"}]}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }
}
