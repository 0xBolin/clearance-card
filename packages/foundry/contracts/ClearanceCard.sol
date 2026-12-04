// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import { IIdentityVerifier } from "./interfaces/IIdentityVerifier.sol";

/// @title ClearanceCard
/// @notice Identity-gated spending card: a cap, an expiry, and an allowlist are enforced
/// onchain. Verified holders (ENS and/or `.ai` Agent ID) may be issued a card; unverified
/// holders are rejected from that path and may only open a stricter fully-prepaid card.
/// Payments register a settlement id so a confirmed debit cannot be replayed.
contract ClearanceCard is ReentrancyGuard {
    enum Lane {
        None,
        Verified,
        Prepaid
    }

    struct Card {
        address holder;
        uint256 cap;
        uint256 spent;
        uint256 balance;
        uint256 expiry;
        address[] allowlist;
        Lane lane;
        IIdentityVerifier.Kind identityKind;
        string identityLabel;
        bool issued;
    }

    struct Settlement {
        bool exists;
        uint256 cardId;
        address payer;
        address to;
        uint256 amount;
        uint256 timestamp;
    }

    address public immutable issuer;
    IIdentityVerifier public verifier;

    uint256 public prepaidMaxCap;
    uint256 public prepaidMaxDuration;
    uint256 public nextCardId;

    mapping(uint256 => Card) private _cards;
    mapping(uint256 => mapping(address => bool)) public isAllowed;
    mapping(address => uint256[]) private _cardIdsByHolder;
    mapping(bytes32 => Settlement) private _settlements;

    event VerifierUpdated(address indexed verifier);
    event PrepaidLimitsUpdated(uint256 prepaidMaxCap, uint256 prepaidMaxDuration);
    event CardIssued(
        uint256 indexed cardId, address indexed holder, Lane lane, uint256 cap, uint256 expiry, string identityLabel
    );
    event CardFunded(uint256 indexed cardId, address indexed from, uint256 amount, uint256 newBalance);
    event Paid(bytes32 indexed settlementId, uint256 indexed cardId, address indexed payer, address to, uint256 amount);
    event CardRefunded(uint256 indexed cardId, address indexed holder, uint256 amount);

    error PolicyRejected(string reason);
    error Unauthorized(string reason);
    error InvalidAddress();
    error TransferFailed();

    modifier onlyIssuer() {
        if (msg.sender != issuer) revert Unauthorized("Only the issuer can change policy settings");
        _;
    }

    constructor(address _issuer, address _verifier, uint256 _prepaidMaxCap, uint256 _prepaidMaxDuration) {
        if (_issuer == address(0) || _verifier == address(0)) revert InvalidAddress();
        if (_prepaidMaxCap == 0 || _prepaidMaxDuration == 0) {
            revert PolicyRejected("Prepaid limits must be greater than zero");
        }
        issuer = _issuer;
        verifier = IIdentityVerifier(_verifier);
        prepaidMaxCap = _prepaidMaxCap;
        prepaidMaxDuration = _prepaidMaxDuration;
    }

    function setVerifier(address _verifier) external onlyIssuer {
        if (_verifier == address(0)) revert InvalidAddress();
        verifier = IIdentityVerifier(_verifier);
        emit VerifierUpdated(_verifier);
    }

    function setPrepaidLimits(uint256 _prepaidMaxCap, uint256 _prepaidMaxDuration) external onlyIssuer {
        if (_prepaidMaxCap == 0 || _prepaidMaxDuration == 0) {
            revert PolicyRejected("Prepaid limits must be greater than zero");
        }
        prepaidMaxCap = _prepaidMaxCap;
        prepaidMaxDuration = _prepaidMaxDuration;
        emit PrepaidLimitsUpdated(_prepaidMaxCap, _prepaidMaxDuration);
    }

    /// @notice Issue a verified-lane card. Identity is checked here and then baked into the card.
    function issueVerifiedCard(uint256 cap, uint256 duration, address[] calldata allowlist)
        external
        payable
        nonReentrant
        returns (uint256 cardId)
    {
        string memory reason = _validatedVerifiedIssue(msg.sender, cap, duration, allowlist);
        if (bytes(reason).length != 0) revert PolicyRejected(reason);

        (bool ok, IIdentityVerifier.Kind kind, string memory label) = verifier.verify(msg.sender);
        if (!ok) revert PolicyRejected("Request rejected: no registered ENS name or .ai Agent ID");

        cardId = _mintCard(msg.sender, cap, duration, allowlist, Lane.Verified, kind, label, msg.value);
    }

    /// @notice Stricter prepaid path for unverified holders. The cap, duration, allowlist, and
    /// full prepayment are all tighter than the verified lane.
    function openPrepaidCard(uint256 cap, uint256 duration, address[] calldata allowlist)
        external
        payable
        nonReentrant
        returns (uint256 cardId)
    {
        string memory reason = _validatedPrepaidIssue(msg.sender, cap, duration, allowlist, msg.value);
        if (bytes(reason).length != 0) revert PolicyRejected(reason);

        cardId =
            _mintCard(msg.sender, cap, duration, allowlist, Lane.Prepaid, IIdentityVerifier.Kind.None, "", msg.value);
    }

    function fund(uint256 cardId) external payable nonReentrant {
        Card storage card = _requireCard(cardId);
        if (msg.value == 0) revert PolicyRejected("Fund amount must be greater than zero");
        card.balance += msg.value;
        emit CardFunded(cardId, msg.sender, msg.value, card.balance);
    }

    /// @notice Debit a card toward an allowlisted payee. `settlementId` is the caller's
    /// idempotency key: a successful debit cannot be replayed with the same id.
    function pay(uint256 cardId, address to, uint256 amount, bytes32 settlementId) external nonReentrant {
        string memory reason = _validatedPay(cardId, msg.sender, to, amount, settlementId);
        if (bytes(reason).length != 0) revert PolicyRejected(reason);

        _recordPayment(cardId, to, amount, settlementId);

        (bool success,) = to.call{ value: amount }("");
        if (!success) revert TransferFailed();
    }

    /// @notice Debit a card and forward `amount` of ETH plus `data` to an allowlisted target.
    /// `to` must already be on this card's allowlist. Calldata is not interpreted: a verified
    /// agent swap puts the Uniswap router on the allowlist and passes the swap calldata here.
    /// A prepaid card has a single payee, so it cannot name the router. A failed call reverts
    /// the debit.
    function payWithCall(uint256 cardId, address to, uint256 amount, bytes32 settlementId, bytes calldata data)
        external
        nonReentrant
    {
        string memory reason = _validatedPayWithCall(cardId, msg.sender, to, amount, settlementId, data);
        if (bytes(reason).length != 0) revert PolicyRejected(reason);

        _recordPayment(cardId, to, amount, settlementId);

        (bool success, bytes memory ret) = to.call{ value: amount }(data);
        if (!success) {
            if (ret.length > 0) {
                assembly {
                    revert(add(ret, 32), mload(ret))
                }
            }
            revert TransferFailed();
        }
    }

    /// @notice After expiry, the holder can recover any unspent balance. There is no issuer drain.
    function withdrawAfterExpiry(uint256 cardId) external nonReentrant {
        Card storage card = _requireCard(cardId);
        if (msg.sender != card.holder) revert Unauthorized("Only the card holder can withdraw leftover funds");
        if (block.timestamp < card.expiry) {
            revert PolicyRejected("Card has not expired; leftover funds stay locked until expiry");
        }
        uint256 amount = card.balance;
        if (amount == 0) revert PolicyRejected("No leftover balance to withdraw");
        card.balance = 0;
        emit CardRefunded(cardId, card.holder, amount);
        (bool success,) = card.holder.call{ value: amount }("");
        if (!success) revert TransferFailed();
    }

    function checkIssueVerified(address holder, uint256 cap, uint256 duration, address[] calldata allowlist)
        external
        view
        returns (bool allowed, string memory reason)
    {
        reason = _validatedVerifiedIssue(holder, cap, duration, allowlist);
        allowed = bytes(reason).length == 0;
    }

    function checkOpenPrepaid(
        address holder,
        uint256 cap,
        uint256 duration,
        address[] calldata allowlist,
        uint256 value
    ) external view returns (bool allowed, string memory reason) {
        reason = _validatedPrepaidIssue(holder, cap, duration, allowlist, value);
        allowed = bytes(reason).length == 0;
    }

    function checkPay(uint256 cardId, address payer, address to, uint256 amount, bytes32 settlementId)
        external
        view
        returns (bool allowed, string memory reason)
    {
        reason = _validatedPay(cardId, payer, to, amount, settlementId);
        allowed = bytes(reason).length == 0;
    }

    function checkPayWithCall(
        uint256 cardId,
        address payer,
        address to,
        uint256 amount,
        bytes32 settlementId,
        bytes calldata data
    ) external view returns (bool allowed, string memory reason) {
        reason = _validatedPayWithCall(cardId, payer, to, amount, settlementId, data);
        allowed = bytes(reason).length == 0;
    }

    function getCard(uint256 cardId) external view returns (Card memory) {
        return _cards[cardId];
    }

    function getCardIds(address holder) external view returns (uint256[] memory) {
        return _cardIdsByHolder[holder];
    }

    function getSettlement(bytes32 settlementId) external view returns (Settlement memory) {
        return _settlements[settlementId];
    }

    function identityOf(address account)
        external
        view
        returns (bool verified, IIdentityVerifier.Kind kind, string memory label)
    {
        return verifier.verify(account);
    }

    function _mintCard(
        address holder,
        uint256 cap,
        uint256 duration,
        address[] calldata allowlist,
        Lane lane,
        IIdentityVerifier.Kind kind,
        string memory label,
        uint256 value
    ) internal returns (uint256 cardId) {
        cardId = ++nextCardId;
        Card storage card = _cards[cardId];
        card.holder = holder;
        card.cap = cap;
        card.expiry = block.timestamp + duration;
        card.lane = lane;
        card.identityKind = kind;
        card.identityLabel = label;
        card.issued = true;
        card.balance = value;

        for (uint256 i = 0; i < allowlist.length; ++i) {
            address payee = allowlist[i];
            isAllowed[cardId][payee] = true;
            card.allowlist.push(payee);
        }

        _cardIdsByHolder[holder].push(cardId);
        emit CardIssued(cardId, holder, lane, cap, card.expiry, label);
        if (value > 0) {
            emit CardFunded(cardId, holder, value, value);
        }
    }

    function _validatedVerifiedIssue(address holder, uint256 cap, uint256 duration, address[] calldata allowlist)
        internal
        view
        returns (string memory)
    {
        (bool verified,,) = verifier.verify(holder);
        if (!verified) {
            return
                "Request rejected: no registered ENS name or .ai Agent ID. You may only open a stricter prepaid card.";
        }
        if (cap == 0) return "Cap must be greater than zero";
        if (duration == 0) return "Duration must be greater than zero";
        string memory allowReason = _validatedAllowlist(allowlist, false);
        if (bytes(allowReason).length != 0) return allowReason;
        return "";
    }

    function _validatedPrepaidIssue(
        address holder,
        uint256 cap,
        uint256 duration,
        address[] calldata allowlist,
        uint256 value
    ) internal view returns (string memory) {
        (bool verified,,) = verifier.verify(holder);
        if (verified) {
            return "Verified holders must use issueVerifiedCard rather than the stricter prepaid path";
        }
        if (cap == 0) return "Cap must be greater than zero";
        if (cap > prepaidMaxCap) {
            return "Prepaid cap is above the unverified maximum; present an identity or lower the cap";
        }
        if (duration == 0) return "Duration must be greater than zero";
        if (duration > prepaidMaxDuration) {
            return "Prepaid duration is above the unverified maximum; present an identity or shorten the term";
        }
        string memory allowReason = _validatedAllowlist(allowlist, true);
        if (bytes(allowReason).length != 0) return allowReason;
        if (value != cap) {
            return "Prepaid cards must be fully funded up front (send value equal to the cap)";
        }
        return "";
    }

    function _validatedAllowlist(address[] calldata allowlist, bool prepaidSingle)
        internal
        pure
        returns (string memory)
    {
        if (allowlist.length == 0) return "Allowlist must contain at least one payee";
        if (prepaidSingle && allowlist.length != 1) {
            return "Unverified prepaid cards may name only a single allowlisted payee";
        }
        for (uint256 i = 0; i < allowlist.length; ++i) {
            if (allowlist[i] == address(0)) return "Allowlist cannot contain the zero address";
        }
        return "";
    }

    function _recordPayment(uint256 cardId, address to, uint256 amount, bytes32 settlementId) internal {
        Card storage card = _cards[cardId];
        card.spent += amount;
        card.balance -= amount;
        _settlements[settlementId] = Settlement({
            exists: true, cardId: cardId, payer: msg.sender, to: to, amount: amount, timestamp: block.timestamp
        });
        emit Paid(settlementId, cardId, msg.sender, to, amount);
    }

    function _validatedPayWithCall(
        uint256 cardId,
        address payer,
        address to,
        uint256 amount,
        bytes32 settlementId,
        bytes calldata data
    ) internal view returns (string memory) {
        if (data.length == 0) return "Calldata is required for a routed payment";
        return _validatedPay(cardId, payer, to, amount, settlementId);
    }

    function _validatedPay(uint256 cardId, address payer, address to, uint256 amount, bytes32 settlementId)
        internal
        view
        returns (string memory)
    {
        Card storage card = _cards[cardId];
        if (!card.issued) return "Unknown or unissued card";
        if (payer != card.holder) return "Only the card holder can pay from this card";
        if (settlementId == bytes32(0)) return "A settlement id is required before a payment can be submitted";
        if (_settlements[settlementId].exists) {
            return "This settlement id was already used; refusing a duplicate debit";
        }
        if (block.timestamp >= card.expiry) return "Card has expired";
        if (amount == 0) return "Payment amount must be greater than zero";
        if (to == address(0)) return "Payee cannot be the zero address";
        if (!isAllowed[cardId][to]) return "Payee is not on this card's allowlist";
        if (card.spent + amount > card.cap) return "Payment would exceed the card's spending cap";
        if (amount > card.balance) return "Card balance is insufficient for this payment";
        return "";
    }

    function _requireCard(uint256 cardId) internal view returns (Card storage card) {
        card = _cards[cardId];
        if (!card.issued) revert PolicyRejected("Unknown or unissued card");
    }
}
