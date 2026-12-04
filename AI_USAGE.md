# AI usage

Bolin set the product, the architecture, and the acceptance bar: an identity-gated settlement card for ETHGlobal Agentic Markets, Classic From Scratch, with a five-step judge walkthrough (unverified refusal or stricter prepaid; issue after a presented ENS name and/or `.ai` Agent ID; a clean payment with a visible settlement hash; a visible refusal for over-cap or unlisted payees; no second payment until a settlement hash exists).

Implementation was AI-assisted. Scaffold-ETH 2 (`npx create-eth@latest clearance-card -s foundry`) is the public starter. Contract, test, deploy, and frontend work in this repository was written with an AI coding agent, then compiled, tested, and run locally. This is not a claim that Bolin hand-wrote the Scaffold-ETH 2 framework or every line of the application.

The agent-swap slice was also written with an AI coding agent: `payWithCall` on `ClearanceCard`, the Foundry unit tests, the Sepolia fork swap test, `ForkRpc.sol` (so pinned fork tests fall back when the public RPC has no archive state), `DeployClearanceCardSepolia.s.sol`, the Agent trade panel, and `FEEDBACK.md`. Pool addresses and the 0.01 ETH quotes were read from Sepolia before they were written down. The new card was not deployed and no swap was broadcast from that session. The prior card address is unchanged.
