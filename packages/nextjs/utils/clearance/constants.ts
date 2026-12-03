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
