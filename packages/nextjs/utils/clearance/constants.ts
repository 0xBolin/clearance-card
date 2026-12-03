// Anvil account #1 — prefilled as the allowlisted merchant for the local demo.
export const MERCHANT_ADDRESS = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const;
// Anvil account #2 — used only to demonstrate an allowlist rejection.
export const UNLISTED_ADDRESS = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC" as const;

export const IdentityKind = {
  None: 0,
  Ens: 1,
  AgentId: 2,
  Both: 3,
} as const;

export type IdentityKindValue = (typeof IdentityKind)[keyof typeof IdentityKind];

export const Lane = {
  None: 0,
  Verified: 1,
  Prepaid: 2,
} as const;

export const DEMO_ENS_LABEL = "alice.eth";
export const DEMO_AGENT_LABEL = "alice.ai";

/** Canonical upgradeable ENS Universal Resolver proxy (same address on mainnet and Sepolia). */
export const ENS_UNIVERSAL_RESOLVER = "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe" as const;

/** SPACE ID soulbound Agent ID NFT on BNB Chain. Confirm with `cast code` before funded use. */
export const SPACE_ID_AGENT_NFT = "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F" as const;

export const SPACE_ID_AGENT_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "handleOf",
    stateMutability: "view",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{ name: "", type: "string" }],
  },
] as const;

export const BSC_RPC_URL = process.env.NEXT_PUBLIC_BSC_RPC_URL || "https://bsc-dataseed.binance.org";

export const SEPOLIA_RPC_URL = process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
