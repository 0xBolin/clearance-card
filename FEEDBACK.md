# Uniswap hackathon feedback notes

These notes are for the human submitting [Uniswap hackathon feedback](https://developers.uniswap.org/hackathon-feedback). This file does not mean that form was submitted.

## What was integrated

Clearance Card is an identity-gated spending card (ENS and/or an Agent ID, a cap, an expiry, an allowlist, a settlement id). A verified agent on Ethereum Sepolia uses that card to swap 0.01 ETH for USDC on Uniswap v3.

The card does not become a generic router. `pay()` still sends ETH to an allowlisted merchant with empty calldata. The new path is `payWithCall`: the same debit, cap, expiry, and settlement-id checks, then `amount` of ETH plus the supplied calldata are forwarded only if `to` is on that card's allowlist. A failed call reverts the debit.

On the updated Sepolia card, a verified issue allowlists Merchant A and SwapRouter02. A prepaid card still has one payee, Merchant A, so an unverified agent cannot name the router.

## Where to look

- `packages/foundry/contracts/ClearanceCard.sol` — `payWithCall`, `checkPayWithCall`
- `packages/nextjs/utils/clearance/uniswap.ts` — QuoterV2 quote and `exactInputSingle` calldata
- `packages/nextjs/utils/clearance/constants.ts` — Sepolia router, quoter, WETH, USDC, and the four pools that had liquidity
- `packages/nextjs/app/_components/AgentTrade.tsx` — the agent trace, the wallet signature, the settlement hash, the USDC received
- `packages/foundry/test/ClearanceCardSepoliaSwap.t.sol` — fork test that swaps on the live 0.3% pool
- `packages/foundry/script/DeployClearanceCardSepolia.s.sol` — new card only; reuses the existing composite verifier

## Pool that was checked

Chain: Ethereum Sepolia (11155111), 4 December 2026.

- SwapRouter02 `0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E`
- QuoterV2 `0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3`
- WETH `0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14`
- USDC `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238`
- Default pool, 0.3% fee: `0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50` (about 54.66 WETH and 3.86M USDC). Quote for 0.01 ETH was 470.407506 USDC.
- The other fee tiers (0.01%, 0.05%, 1%) also had balances and quoted about 468–470 USDC. The UI picks the best quote at click time.

The swap calldata is SwapRouter02 `exactInputSingle` with `tokenIn = WETH`. The router wraps the ETH the card forwards. USDC is sent to the agent wallet, not left in the card.

## Not done here

- The feedback form was not submitted.
- The updated ClearanceCard was not deployed. The prior card `0x6B1a21F7593743F236d541b646B86D667B6F2311` has `pay()` only. The Agent trade panel will not broadcast a swap until the new address is recorded.
- Anvil has no Uniswap pool. The local agent loop pays Merchant A and labels that as a payment fallback.
