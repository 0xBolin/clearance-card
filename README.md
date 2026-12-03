# Clearance Card

Identity-gated settlement card for [ETHGlobal Agentic Markets](https://ethglobal.com/). A holder presents a registered ENS name and/or a `.ai` Agent ID, receives a card with a cap, a term, and an allowlist, and can settle a payment. Unverified requests are rejected from that path (or limited to a stricter prepaid lane). Over-cap, unlisted, and unconfirmed retries fail closed, with the reason shown in the UI.

Working name: **Clearance Card**. Local demo first (Foundry Anvil + Next.js). Sepolia is a later step.

This project is a Scaffold-ETH 2 app (`npx create-eth@latest clearance-card -s foundry`, create-eth@2.1.0, Foundry + Next.js + RainbowKit + wagmi/viem). See [AI_USAGE.md](./AI_USAGE.md) for how the work was split between Bolin and AI assistance.

## Five-step demo

1. **Identity gate.** Leave the connected wallet unverified and click “Try a verified card while unverified”. The refusal reason is shown on the page. Optionally open a stricter prepaid card (smaller cap, shorter term, single payee, fully funded).
2. **Issue a card.** Present a mock ENS name (`alice.eth`) and/or a mock `.ai` Agent ID (`alice.ai`), then issue a verified card with a cap, a duration, and Merchant A on the allowlist.
3. **Clean payment.** Pay Merchant A within the remaining cap. The settlement transaction hash is shown and links to the local [block explorer](http://localhost:3000/blockexplorer).
4. **Policy refusals.** Click “Pay over cap” or “Pay an unlisted address”. The contract’s reason is shown; no debit is sent when the policy rejects it.
5. **No hash, no retry.** Click “Hold a payment (no hash yet)” then “Retry now” — the UI refuses a second payment because there is no settlement hash. Submit the held payment to get a hash, then “Replay the same settlement id” to see the onchain duplicate-debit refusal.

Anvil confirms quickly, which is why step 5 includes an explicit hold. The client will also refuse a second in-flight payment (`pending`) until a hash is confirmed.

## Requirements

- Node.js >= 22.13
- Yarn (v1 or Yarn 4 via Corepack)
- Foundry (`forge`, `anvil`, `cast`) — [getfoundry.sh](https://getfoundry.sh)
- `make` (Scaffold-ETH 2’s `yarn chain` / `yarn deploy` wrappers use it)
- Git, with submodules after a fresh clone:

```bash
git submodule update --init --recursive
```

## Start the local demo

From `/workspace/clearance-card` (or your clone of this repo):

```bash
yarn install

# Terminal 1 — local Anvil chain (http://127.0.0.1:8545, chain id 31337)
yarn chain

# Terminal 2 — deploy MockIdentityVerifier + ClearanceCard and refresh frontend ABIs
yarn deploy

# Terminal 3 — Next.js app
yarn start
```

Open [http://localhost:3000](http://localhost:3000). Connect Wallet → Burner Wallet. If the burner has no ETH, use the faucet in the header or footer.

Optional: [http://localhost:3000/debug](http://localhost:3000/debug) calls every contract function; [http://localhost:3000/blockexplorer](http://localhost:3000/blockexplorer) shows local transactions.

### Tests

```bash
yarn test
```

This runs Foundry unit tests, cap-boundary fuzz tests, and a handler-driven invariant: `address(card).balance` equals the sum of card balances.

## Contracts

| Contract | Role |
| --- | --- |
| `IIdentityVerifier` | Pluggable `verify(address) → (verified, kind, label)`. Fail closed. |
| `MockIdentityVerifier` | Local demo: an account starts unverified; `setOwnIdentity` presents a mock ENS or Agent ID. |
| `EnsIdentityVerifier` | Slot for later Sepolia/mainnet ENS. Currently fail-closed; not deployed on Anvil. Registry to wire later: `0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e`. |
| `SpaceIdAgentVerifier` | Slot for `.ai` Agent ID via SPACE ID’s soulbound NFT `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` on BNB Chain (`balanceOf` / `handleOf`). Not deployed on Anvil so night one is not blocked on a cross-chain read. Confirm that address onchain before any funded use. |
| `ClearanceCard` | Cap, expiry, allowlist, lanes, and a settlement-id registry. Identity is checked at issuance and recorded on the card. |

Default prepaid limits (constructor args, not magic gas numbers): **0.05 ETH** cap and **1 hour** duration. Verified cards use the cap and duration you enter in the UI (demo default: 0.1 ETH, 24 hours). Merchant A is Anvil account #1 (`0x70997970C51812dc3A010C7d01b50e0d17dc79C8`). The unlisted payee is Anvil account #2 (`0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC`).

The settlement *transaction hash* is produced by the wallet/chain and shown in the UI (it is not stored inside the contract). The contract registers a caller-chosen `settlementId` and refuses a second successful debit with the same id.

## State transitions

| Transition | Caller | Why they pay gas | If nobody calls |
| --- | --- | --- | --- |
| `setOwnIdentity` (mock only) | The account itself | Updates the demo identity | Account stays unverified; verified issuance stays rejected |
| `issueVerifiedCard` | Verified holder | Receives a funded card | No verified card; payments cannot start on that lane |
| `openPrepaidCard` | Unverified holder | Receives a tighter, fully funded card | No prepaid card |
| `fund` | Anyone | Credits a card’s ETH balance | A zero-balance card cannot pay (fail closed) |
| `pay` | Card holder | Moves ETH to an allowlisted payee and records a settlement id | Funds stay in the card |
| `withdrawAfterExpiry` | Card holder | Recovers leftover ETH after expiry | Leftover stays locked in the card until a holder withdraws |

The issuer can change the verifier and prepaid limits for *future* cards. The issuer cannot drain a card. There is no upgrade proxy.

## CROPS (short)

- **Censorship resistance:** Already issued cards are not re-checked against the verifier at payment time, so flipping a mock identity cannot freeze an existing card. The issuer can point new issuance at a different verifier.
- **Open source:** MIT, same as Scaffold-ETH 2. Self-host the app and the local chain.
- **Privacy:** Identities, allowlists, and payments are public onchain.
- **Security:** Fail closed. No proxy. No issuer drain. Holder escape path is `withdrawAfterExpiry`.
- **Compromise accepted:** Local demo identity is a mock. Real ENS / SPACE ID are not live on Anvil.
- **Escape path:** After expiry, the holder withdraws leftover ETH.

## What this prototype is not

No hardware threshold / MPC, no mainnet custody revocation, no credit or invoice financing, no multi-agent trading, no prediction market, no Uniswap swap on this first slice, and no quantum / post-quantum signature story. Card actions are verifiable ETH payments on a local chain (and later a testnet), plus settlement hashes and idempotent retries.

## Later: Sepolia

The frontend and deploy scripts still target Foundry/Anvil. To go to Sepolia you will need a funded deployer keystore (`yarn account:generate` or `yarn account:import` — do not paste a raw private key into chat), an RPC key in `packages/foundry/.env`, `yarn deploy --network sepolia`, and a verifier that actually reads ENS. GitHub push is a separate step once the remote is connected; this repo is local only for now.

## License

MIT. Scaffold-ETH 2 starter is from BuidlGuidl; application contracts and the demo UI are for this hackathon project.
