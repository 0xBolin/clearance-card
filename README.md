# Clearance Card

Identity-gated settlement card for [ETHGlobal Agentic Markets](https://ethglobal.com/). A holder presents a registered ENS name and/or a `.ai` Agent ID, receives a card with a cap, a term, and an allowlist, and can settle a payment. Unverified requests are rejected from that path (or limited to a stricter prepaid lane). Over-cap, unlisted, and unconfirmed retries fail closed, with the reason shown in the UI.

Working name: **Clearance Card**. The five-step demo runs on local Foundry Anvil and on Sepolia against the deployed contracts below.

This project is a Scaffold-ETH 2 app (`npx create-eth@latest clearance-card -s foundry`, create-eth@2.1.0, Foundry + Next.js + RainbowKit + wagmi/viem). See [AI_USAGE.md](./AI_USAGE.md) for how the work was split between Bolin and AI assistance.

## Five-step demo

1. **Identity gate.** Leave the connected wallet unverified and click “Try a verified card while unverified”. The refusal reason is shown on the page. Optionally open a stricter prepaid card (smaller cap, shorter term, single payee, fully funded).
2. **Issue a card.** On Anvil, present a mock ENS name (`alice.eth`) and/or a mock `.ai` Agent ID (`alice.ai`), then issue a verified card with a cap, a duration, and Merchant A on the allowlist. On Sepolia, connect the wallet whose primary name is already set (for example `bolin.eth`) — mock “Present ENS / Agent ID” buttons are hidden there.
3. **Clean payment.** Pay Merchant A within the remaining cap. The settlement transaction hash is shown and is clickable: the local [block explorer](http://localhost:3000/blockexplorer) on Anvil, or Sepolia Etherscan on testnet.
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

No hardware threshold / MPC, no mainnet custody revocation, no credit or invoice financing, no multi-agent trading, no prediction market, no Uniswap swap on this first slice, and no quantum / post-quantum signature story. Card actions are verifiable ETH payments on a local chain (and later a testnet), plus settlement hashes and idempotent retries.

## Identity on Sepolia and BNB Chain

The local five-step demo is unchanged: `yarn chain` + `yarn deploy` still puts `MockIdentityVerifier` on the card. The UI still offers mock “Present ENS / Agent ID” buttons only on Anvil (chain id 31337).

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
| `ClearanceCard` | [`0x6B1a21F7593743F236d541b646B86D667B6F2311`](https://sepolia.etherscan.io/address/0x6B1a21F7593743F236d541b646B86D667B6F2311) | [`0x26bfdb436550f90e2c54bfde8b862b14e2ed03ed6bac26beb9111a176b46fcb2`](https://sepolia.etherscan.io/tx/0x26bfdb436550f90e2c54bfde8b862b14e2ed03ed6bac26beb9111a176b46fcb2) |

`EnsIdentityVerifier` is wired to the official Universal Resolver `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe`. The card uses the composite verifier (ENS OR issuer attestation). Prepaid limits are 0.05 ETH and 1 hour. Do not put a raw private key in git or in chat.

Public frontend RPCs (no API key) can be set in `packages/nextjs/.env.local` — see `.env.example`. `packages/foundry/.env` is gitignored. A public Sepolia frontend build should set `NEXT_PUBLIC_DEFAULT_CHAIN_ID=11155111` so the UI opens on Ethereum Sepolia instead of Anvil.

### Public Sepolia demo

The hosted frontend is at [https://clearance-card.laubolin0816.workers.dev](https://clearance-card.laubolin0816.workers.dev). It talks to the Sepolia contracts below. Rebuild the static export with `NEXT_PUBLIC_IPFS_BUILD=true NEXT_PUBLIC_DEFAULT_CHAIN_ID=11155111 yarn build` in `packages/nextjs` before redeploying the Worker.

### Walk the five-step demo on Sepolia

Open [https://clearance-card.laubolin0816.workers.dev](https://clearance-card.laubolin0816.workers.dev).

Use a wallet that already has a Sepolia primary ENS name (the ETHGlobal wallet `0x0985d0d169107DdB5F72FBfD53cAe1e28930d17F` is `bolin.eth`) and enough Sepolia ETH for the card cap plus gas (~0.1 ETH at the demo default, plus a little more). Switch the wallet to **Ethereum Sepolia**, open the app, and connect that account. The onchain verifier should show `bolin.eth`. The live BNB Chain Agent ID handle is a read-only check and does not by itself unlock verified issuance.

1. While still unverified (or with a different account that has no primary name), click “Try a verified card while unverified” and read the refusal. The stricter prepaid lane is optional (0.05 ETH, 1 hour, fully funded).
2. Connect the `bolin.eth` wallet and click “Issue verified card and fund the cap”. Merchant A on Sepolia is the project deployer `0x63E4a3d0a711Ac7bd06F3c652a545BC3923e23B8`.
3. Pay Merchant A (demo default 0.01 ETH). When the transaction confirms, click the settlement hash — it opens [Sepolia Etherscan](https://sepolia.etherscan.io/).
4. Click “Pay over cap” and “Pay an unlisted address” (the unlisted payee is `0x000000000000000000000000000000000000dEaD`). The refusal reason is shown; no debit is sent.
5. Click “Hold a payment (no hash yet)” then “Retry now” to see the UI block. Submit the held payment, then “Replay the same settlement id” to see the onchain refusal.

Do not use Anvil account #1 / #2 as merchants on Sepolia. The Binance Agentic Wallet can be connected if you want the UI to show handle `bolin` from BNB Chain; it has no Sepolia ETH and is not the wallet for issuing or paying on this testnet.


## License

MIT. Scaffold-ETH 2 starter is from BuidlGuidl; application contracts and the demo UI are for this hackathon project.
