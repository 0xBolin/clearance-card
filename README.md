# Clearance Card

Identity-gated settlement card for [ETHGlobal Agentic Markets](https://ethglobal.com/). A holder presents a registered ENS name and/or a `.ai` Agent ID, receives a card with a cap, a term, and an allowlist, and can settle a payment or, on Sepolia, swap through Uniswap under the card. Unverified requests are rejected from that path (or limited to a stricter prepaid lane). Over-cap, unlisted, and unconfirmed retries fail closed, with the reason shown in the UI.

Working name: **Clearance Card**. The six-step demo runs on local Foundry Anvil and on Sepolia against the deployed contracts below. The public walkthrough is at [https://clearance-card.laubolin0816.workers.dev](https://clearance-card.laubolin0816.workers.dev).

This project is a Scaffold-ETH 2 app (`npx create-eth@latest clearance-card -s foundry`, create-eth@2.1.0, Foundry + Next.js + RainbowKit + wagmi/viem). See [AI_USAGE.md](./AI_USAGE.md) for how the work was split between Bolin and AI assistance.

## Six-step demo

The home page is one URL. The introduction is a cover. Start opens the six steps. One step is on screen at a time. Continue unlocks after that step succeeds. Back returns to an earlier step, or from the first step to the cover, and does not clear the wallet or the card.

1. **Identity.** Leave the connected wallet unverified and click “Try a verified card while unverified”. The refusal reason is shown on the page. Optionally open a stricter prepaid card (smaller cap, shorter term, single payee, fully funded). On Sepolia, a primary ENS name such as `bolin.eth` can unlock a verified card. The `.ai` handle from BNB Chain is a live read only and does not by itself unlock a Sepolia verified card.
2. **Issue a card.** On Anvil, present a mock ENS name (`alice.eth`) and/or a mock `.ai` Agent ID (`alice.ai`), then issue a verified card with a cap, a duration, and Merchant A on the allowlist. On Sepolia, connect the wallet whose primary name is already set (for example `bolin.eth`) — mock “Present ENS / Agent ID” buttons are hidden there. A verified Sepolia card is issued with Merchant A and Uniswap SwapRouter02 on the allowlist. Prepaid cards stay single-payee (Merchant A only).
3. **Agent trade.** The actor on screen is the ENS label from the card verifier (`bolin.eth` when verified, otherwise “unverified agent”; on Anvil, `alice.eth` after “Present ENS”). On the live Sepolia card this is a 0.01 ETH to USDC swap through Uniswap, under the card. Anvil has no Uniswap pool, so that path does not invent a swap: it settles 0.01 ETH to Merchant A through `pay()` and says so. Unverified wallets are refused with the same identity-gate reason as verified issuance. Over-cap, a router that is not allowlisted, and a replayed settlement id are refused with the contract reason.
4. **Payment.** Pay Merchant A within the remaining cap (demo default 0.01 ETH). The settlement transaction hash is shown and is clickable: the local [block explorer](http://localhost:3000/blockexplorer) on Anvil, or Sepolia Etherscan on testnet.
5. **Refusals.** Click “Pay over cap” or “Pay an unlisted address”. The contract’s reason is shown; no debit is sent when the policy rejects it.
6. **Retry.** A payment cannot be retried until it has a transaction hash. On Anvil, click “Hold a payment (no hash yet)” then “Retry now” — the UI refuses a second payment because there is no settlement hash. Submit the held payment to get a hash, then “Replay the same settlement id” to see the onchain duplicate-debit refusal. On Sepolia, wait until a payment confirms, then replay the same settlement id.

Anvil confirms quickly, which is why step 6 includes an explicit hold. The client will also refuse a second in-flight payment (`pending`) until a hash is confirmed.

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

This runs Foundry unit tests, cap-boundary fuzz tests, a handler-driven invariant (`address(card).balance` equals the sum of card balances), and live-RPC fork tests: mainnet ENS (`vitalik.eth`) and Sepolia ENSv2 (`picartotest.eth`) through the official Universal Resolver, plus the SPACE ID Agent ID contract on BNB Chain. Fork tests use public RPCs and fall back to the chain head if a pinned block is no longer served.

## Contracts

| Contract | Role |
| --- | --- |
| `IIdentityVerifier` | Pluggable `verify(address) → (verified, kind, label)`. Fail closed. |
| `MockIdentityVerifier` | Local Anvil demo only: an account starts unverified; `setOwnIdentity` presents a mock ENS or Agent ID. Still what `yarn deploy` (localhost) wires into the card. |
| `EnsIdentityVerifier` | Trustless onchain ENS check through the official upgradeable Universal Resolver proxy `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` (same address on mainnet and Sepolia; the entrypoint the official ENS App uses for the current ENSv2 deployment). Requires a reverse record whose name independently forward-resolves back to the same address. Missing records, reverts (including OffchainLookup / CCIP-Read), and mismatches are unverified. A contract cannot complete CCIP-Read HTTP, so offchain-only names will not pass. Not deployed on Anvil. |
| `SpaceIdAgentVerifier` | Trustless on BNB Chain only: reads SPACE ID’s soulbound Agent ID NFT `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` (`balanceOf` / `handleOf`). Deploy this only on BNB Chain or a BSC fork — a Sepolia card cannot `eth_call` it. |
| `AgentIdAttester` | Sepolia-side attestation that an address has an Agent ID handle. This is **not** a bridge and **not** a trustless BNB Chain read. Only the attester (the card issuer after a Sepolia deploy) can write or revoke a record. |
| `CompositeIdentityVerifier` | ORs the ENS verifier and the Agent ID attester for Sepolia issuance. One failing branch does not pass the other. |
| `ClearanceCard` | Cap, expiry, allowlist, lanes, and a settlement-id registry. Identity is checked at issuance and recorded on the card. |

Default prepaid limits (constructor args, not magic gas numbers): **0.05 ETH** cap and **1 hour** duration. Verified cards use the cap and duration you enter in the UI (demo default: 0.1 ETH, 24 hours).

Merchant and unlisted payees are chosen by the connected chain (the allowlist is set when a card is issued; there is no global onchain merchant list to update):

| Network | Merchant A (allowlisted) | Unlisted payee (refusal demo only) |
| --- | --- | --- |
| Anvil (31337) | Account #1 `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | Account #2 `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` |
| Sepolia (11155111) | Project deployer `0x63E4a3d0a711Ac7bd06F3c652a545BC3923e23B8` | Burn address `0x000000000000000000000000000000000000dEaD` |

The settlement *transaction hash* is produced by the wallet/chain and shown in the UI (it is not stored inside the contract). The contract registers a caller-chosen `settlementId` and refuses a second successful debit with the same id.

## State transitions

| Transition | Caller | Why they pay gas | If nobody calls |
| --- | --- | --- | --- |
| `setOwnIdentity` (mock only) | The account itself | Updates the demo identity | Account stays unverified; verified issuance stays rejected |
| `attest` / `revoke` (Sepolia attester) | Card issuer / attester | Records or clears a Sepolia Agent ID attestation | Agent ID does not affect onchain issuance; live BNB Chain reads still show in the UI |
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

No hardware threshold / MPC, no mainnet custody revocation, no credit or invoice financing, no multi-agent trading, no prediction market, and no quantum / post-quantum signature story. Card actions are verifiable ETH payments, plus one constrained Uniswap v3 swap on Ethereum Sepolia through the updated card. Settlement hashes and idempotent retries stay in place.

## Identity on Sepolia and BNB Chain

The local six-step demo is unchanged: `yarn chain` + `yarn deploy` still puts `MockIdentityVerifier` on the card. The UI still offers mock “Present ENS / Agent ID” buttons only on Anvil (chain id 31337).

On Sepolia, issuance is gated by `CompositeIdentityVerifier`:

| Check | What it is | Trust |
| --- | --- | --- |
| ENS primary name | `EnsIdentityVerifier` reads the official Universal Resolver `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` on Sepolia. The name must reverse-resolve and forward-resolve to the same address. | Trustless onchain. Fail closed. Offchain / CCIP-Read-only names will not pass. |
| SPACE ID Agent ID (UI) | The app does a browser `eth_call` to `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` on BNB Chain (`balanceOf` / `handleOf`) and shows the handle for the **connected** wallet. | Live read only. The Sepolia card cannot see this. It is not a fake onchain registration. |
| Agent ID (issuance) | `AgentIdAttester` on Sepolia, written by the issuer. | Attestation, not a bridge. Labelled as such in the UI and here. |

You can confirm a handle yourself (replace the address):

```bash
cast call 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F "handleOf(address)(string)" 0xYourAddress --rpc-url https://bsc-dataseed.binance.org
```

### Register a Sepolia ENS name for the demo

Neither of the project wallets is registered for you in this repo. To get a name a judge (or you) can use:

1. Fund the wallet with Sepolia ETH (gas). A working faucet: [Google Cloud Sepolia faucet](https://cloud.google.com/application/web3/faucet/ethereum/sepolia).
2. Open the official [Sepolia ENS App](https://sepolia.app.ens.domains/) (explorer: [sepolia.explorer.ens.domains](https://sepolia.explorer.ens.domains/)).
3. Register a name. The registration fee is MockUSDC (test token, freely mintable — see the [ENS app-developer docs](https://docs.ens.domains/ensv2/tutorial-app-developers/)).
4. Set that name as the wallet’s **primary name** so a reverse record exists and the name forward-resolves to the same address.

The official Sepolia ENS App registers names on the current ENSv2 deployment and resolves through the Universal Resolver proxy above. This project’s verifier uses that same proxy and requires a matching forward resolution. It does not rely on the legacy v1 registry (`0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e`), which is listed as Sepolia (Legacy) and is no longer what the official app uses.

### Deploy to Sepolia

`foundry.toml` points the `sepolia` RPC at `https://ethereum-sepolia-rpc.publicnode.com`. Do not put a raw private key in git or in chat. Generate or import a Foundry keystore (`yarn account:generate` or `cast wallet import`), then:

```bash
yarn deploy --file DeploySepolia.s.sol --network sepolia --keystore clearance-card-sepolia
```

That script deploys `EnsIdentityVerifier`, `AgentIdAttester` (attester = deployer), `CompositeIdentityVerifier`, and `ClearanceCard`. Localhost deploys stay on the mock verifier.

Sepolia contracts, already broadcast from `0x63E4a3d0a711Ac7bd06F3c652a545BC3923e23B8` (4 December 2026, 02:51 Asia/Shanghai). Frontend addresses are also in `packages/nextjs/contracts/deployedContracts.ts`.

| Contract | Address | Deploy transaction |
| --- | --- | --- |
| `EnsIdentityVerifier` | [`0x344FfAd2f4864cB770b656fa97543158e99D7Fe5`](https://sepolia.etherscan.io/address/0x344FfAd2f4864cB770b656fa97543158e99D7Fe5) | [`0xf7abdfbf7373df6700de96e17c38de798de1c4bcbb6f3961ceac6d192147347a`](https://sepolia.etherscan.io/tx/0xf7abdfbf7373df6700de96e17c38de798de1c4bcbb6f3961ceac6d192147347a) |
| `AgentIdAttester` | [`0xc34E56A8DDeb68FE1CFb7D4A421fcFCa27c609f2`](https://sepolia.etherscan.io/address/0xc34E56A8DDeb68FE1CFb7D4A421fcFCa27c609f2) | [`0xd5a9391b3fe0ba353f4079fe3e59a3ab119fbe933485d32bc8caa98585ee55df`](https://sepolia.etherscan.io/tx/0xd5a9391b3fe0ba353f4079fe3e59a3ab119fbe933485d32bc8caa98585ee55df) |
| `CompositeIdentityVerifier` | [`0x06f6Aaa2dbFa00F621B1Ea693d9E8Ccd558290C6`](https://sepolia.etherscan.io/address/0x06f6Aaa2dbFa00F621B1Ea693d9E8Ccd558290C6) | [`0xfaf95dc59050747829731702287a4d3c59a8a7eb5b7146190e4991625cc51a0a`](https://sepolia.etherscan.io/tx/0xfaf95dc59050747829731702287a4d3c59a8a7eb5b7146190e4991625cc51a0a) |
| `ClearanceCard` (prior deployment, `pay()` only) | [`0x6B1a21F7593743F236d541b646B86D667B6F2311`](https://sepolia.etherscan.io/address/0x6B1a21F7593743F236d541b646B86D667B6F2311) | [`0x26bfdb436550f90e2c54bfde8b862b14e2ed03ed6bac26beb9111a176b46fcb2`](https://sepolia.etherscan.io/tx/0x26bfdb436550f90e2c54bfde8b862b14e2ed03ed6bac26beb9111a176b46fcb2) |
| `ClearanceCard` with `payWithCall` | [`0x45049C0988934284c16C9576486E6bb1DED2ACd3`](https://sepolia.etherscan.io/address/0x45049C0988934284c16C9576486E6bb1DED2ACd3) | [`0x665d40a778e989db0e999d661849578a8c64a98cf4f8ad4bbb6c09f2c588a447`](https://sepolia.etherscan.io/tx/0x665d40a778e989db0e999d661849578a8c64a98cf4f8ad4bbb6c09f2c588a447) |

`EnsIdentityVerifier` is wired to the official Universal Resolver `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe`. The card uses the composite verifier (ENS OR issuer attestation). Prepaid limits are 0.05 ETH and 1 hour. Do not put a raw private key in git or in chat.

The prior card cannot forward calldata. `payWithCall` is a new function, so the swap needs a new card and does not need new verifiers. This was not broadcast from the environment that added the function:

```bash
yarn deploy --file DeployClearanceCardSepolia.s.sol --network sepolia --keystore clearance-card-sepolia
```

That script deploys only `ClearanceCard`, pointed at the existing composite verifier `0x06f6Aaa2dbFa00F621B1Ea693d9E8Ccd558290C6`. The new card is at `0x45049C0988934284c16C9576486E6bb1DED2ACd3` (4 December 2026, 15:53 Asia/Shanghai), recorded in `packages/nextjs/contracts/deployedContracts.ts`. Keep `0x6B1a21F7593743F236d541b646B86D667B6F2311` listed as the prior `pay()`-only deployment.

Public frontend RPCs (no API key) can be set in `packages/nextjs/.env.local` — see `.env.example`. `packages/foundry/.env` is gitignored. A public Sepolia frontend build should set `NEXT_PUBLIC_DEFAULT_CHAIN_ID=11155111` so the UI opens on Ethereum Sepolia instead of Anvil.

### Public Sepolia demo

The hosted frontend is at [https://clearance-card.laubolin0816.workers.dev](https://clearance-card.laubolin0816.workers.dev). It talks to the Sepolia contracts below. Rebuild the static export with `NEXT_PUBLIC_IPFS_BUILD=true NEXT_PUBLIC_DEFAULT_CHAIN_ID=11155111 yarn build` in `packages/nextjs` before redeploying the Worker.

### Walk the demo on Sepolia

Open [https://clearance-card.laubolin0816.workers.dev](https://clearance-card.laubolin0816.workers.dev). The home page is one URL. The introduction is a cover. Start opens the six steps. One step is on screen at a time. Continue unlocks after that step succeeds. Back returns to an earlier step, or from the first step to the cover, and does not clear the wallet or the card.

Use a wallet that already has a Sepolia primary ENS name (the ETHGlobal wallet `0x0985d0d169107DdB5F72FBfD53cAe1e28930d17F` is `bolin.eth`) and enough Sepolia ETH for the card cap plus gas (~0.1 ETH at the demo default, plus a little more). Switch the wallet to **Ethereum Sepolia**, open the app, and connect that account. The onchain verifier should show `bolin.eth`. The live BNB Chain Agent ID handle is a read-only check and does not by itself unlock verified issuance.

1. Identity. While still unverified (or with a different account that has no primary name), click “Try a verified card while unverified” and read the refusal. The stricter prepaid lane is optional (0.05 ETH, 1 hour, fully funded). A wallet that is already `bolin.eth` can continue.
2. Issue a card. Click “Issue verified card and fund the cap”. Merchant A on Sepolia is the project deployer `0x63E4a3d0a711Ac7bd06F3c652a545BC3923e23B8`.
3. Agent trade. The large name is the connected identity (`bolin.eth` when verified, otherwise “unverified agent”). Run that agent. On the live Sepolia card this is a Uniswap swap; details are under “Agent swap on Sepolia” below.
4. Payment. Pay Merchant A (demo default 0.01 ETH). When the transaction confirms, click the settlement hash — it opens [Sepolia Etherscan](https://sepolia.etherscan.io/).
5. Refusals. Click “Pay over cap” and “Pay an unlisted address” (the unlisted payee is `0x000000000000000000000000000000000000dEaD`). The refusal reason is shown; no debit is sent.
6. Retry. On Sepolia, wait until a payment confirms, then click “Replay the same settlement id” to see the onchain refusal. The “Hold a payment (no hash yet)” button is for the local chain, where confirmation is instant; you can still use “Retry now” before a hash exists to see the UI block.

Do not use Anvil account #1 / #2 as merchants on Sepolia. The Binance Agentic Wallet can be connected if you want the UI to show handle `bolin` from BNB Chain; it has no Sepolia ETH and is not the wallet for issuing or paying on this testnet.

### Agent swap on Sepolia

The agent is the ENS name the card verifier already accepted (for this demo, `bolin.eth` on `0x0985d0d169107DdB5F72FBfD53cAe1e28930d17F`). After the updated card is deployed and a verified card is issued, the allowlist is Merchant A plus Uniswap v3 SwapRouter02. Prepaid cards stay single-payee (Merchant A only), so an unverified agent cannot name the router.

Checked against Ethereum Sepolia on 4 December 2026. Official contracts:

| Contract | Address |
| --- | --- |
| SwapRouter02 | [`0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E`](https://sepolia.etherscan.io/address/0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E) |
| QuoterV2 | [`0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3`](https://sepolia.etherscan.io/address/0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3) |
| v3 factory | [`0x0227628f3F023bb0B980b67D528571c95c6DaC1c`](https://sepolia.etherscan.io/address/0x0227628f3F023bb0B980b67D528571c95c6DaC1c) |
| WETH | [`0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14`](https://sepolia.etherscan.io/address/0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14) |
| USDC | [`0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238`](https://sepolia.etherscan.io/address/0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238) |

`factory.getPool(WETH, USDC, fee)` returned pools with token balances, and QuoterV2 quoted 0.01 ETH to about 470 USDC on each fee tier. The 0.3% pool quoted the most for that size and is the default:

| Fee | Pool | WETH in pool | USDC in pool | Quote for 0.01 ETH |
| --- | --- | --- | --- | --- |
| 0.01% | [`0xFeEd501c2B21D315F04946F85fC6416B640240b5`](https://sepolia.etherscan.io/address/0xFeEd501c2B21D315F04946F85fC6416B640240b5) | 3.41 | 524,937 | 469.97 USDC |
| 0.05% | [`0x3289680dD4d6C10bb19b899729cda5eEF58AEfF1`](https://sepolia.etherscan.io/address/0x3289680dD4d6C10bb19b899729cda5eEF58AEfF1) | 100.87 | 54,210,792 | 470.31 USDC |
| 0.3% | [`0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50`](https://sepolia.etherscan.io/address/0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50) | 54.66 | 3,861,946 | 470.41 USDC |
| 1% | [`0x6418EEC70f50913ff0d756B48d32Ce7C02b47C47`](https://sepolia.etherscan.io/address/0x6418EEC70f50913ff0d756B48d32Ce7C02b47C47) | 1,060.50 | 38,123,278 | 468.36 USDC |

The UI quotes all four at click time and uses the best non-zero output. It then asks the agent wallet to sign `payWithCall` to SwapRouter02 with `exactInputSingle` (WETH in, USDC out, recipient = the agent). The card debits 0.01 ETH, registers a settlement id, and forwards the ETH plus that calldata. A failed swap reverts the debit. The settlement hash opens on Sepolia Etherscan, and the panel shows the USDC balance increase.

Universal Router `0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3` is not on the allowlist. “Agent tries a router that is not allowlisted” reads the contract reason and does not send a swap. “Agent tries over cap” and “Replay the agent settlement id” do the same.

`packages/foundry/test/ClearanceCardSepoliaSwap.t.sol` forks Sepolia and performs this swap against the live 0.3% pool. It does not use a stand-in price.


## License

MIT. Scaffold-ETH 2 starter is from BuidlGuidl; application contracts and the demo UI are for this hackathon project.
