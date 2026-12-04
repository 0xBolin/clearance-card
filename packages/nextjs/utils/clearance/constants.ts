import type { Address } from "viem";
import { hardhat, sepolia } from "viem/chains";

// Anvil account #1 — prefilled as the allowlisted merchant for the local demo.
export const MERCHANT_ADDRESS = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const;
// Anvil account #2 — used only to demonstrate an allowlist rejection.
export const UNLISTED_ADDRESS = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC" as const;

/** Project Sepolia deployer — Merchant A for the testnet demo. Successful card payments go here. */
export const SEPOLIA_MERCHANT_ADDRESS = "0x63E4a3d0a711Ac7bd06F3c652a545BC3923e23B8" as const;
/** Clearly distinct Sepolia burn address used only to demonstrate an allowlist refusal. */
export const SEPOLIA_UNLISTED_ADDRESS = "0x000000000000000000000000000000000000dEaD" as const;

export const SEPOLIA_CLEARANCE_CARD = "0x6B1a21F7593743F236d541b646B86D667B6F2311" as const;

export const payeesFor = (chainId: number): { merchant: Address; unlisted: Address } => {
  if (chainId === sepolia.id) {
    return { merchant: SEPOLIA_MERCHANT_ADDRESS, unlisted: SEPOLIA_UNLISTED_ADDRESS };
  }
  return { merchant: MERCHANT_ADDRESS, unlisted: UNLISTED_ADDRESS };
};

export const isLocalChain = (chainId: number) => chainId === hardhat.id;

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

/**
 * ClearanceCard deployed on Sepolia before `payWithCall` existed.
 * `pay()` on this address still settles ETH to an allowlisted payee.
 * A new card must be deployed with `DeployClearanceCardSepolia.s.sol` before an agent swap can be broadcast.
 */
export const PRIOR_SEPOLIA_CLEARANCE_CARD = "0x6B1a21F7593743F236d541b646B86D667B6F2311" as const;

/** Official Uniswap v3 SwapRouter02 on Ethereum Sepolia. Confirmed `WETH9()` and `factory()`. */
export const SEPOLIA_SWAP_ROUTER_02 = "0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E" as const;
/** Official Universal Router. Not on the verified-card allowlist; used only to show an allowlist refusal. */
export const SEPOLIA_UNIVERSAL_ROUTER = "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3" as const;
export const SEPOLIA_QUOTER_V2 = "0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3" as const;
export const SEPOLIA_V3_FACTORY = "0x0227628f3F023bb0B980b67D528571c95c6DaC1c" as const;
export const SEPOLIA_WETH = "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14" as const;
export const SEPOLIA_USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" as const;
export const SEPOLIA_USDC_DECIMALS = 6;

/**
 * Live WETH/USDC pools read from the v3 factory on 4 December 2026.
 * The 0.3% pool quoted the best output for 0.01 ETH (about 470.41 USDC) and is the default.
 * The demo still quotes every fee at click time and uses the best non-zero quote.
 */
export const SEPOLIA_WETH_USDC_POOLS = {
  100: "0xFeEd501c2B21D315F04946F85fC6416B640240b5",
  500: "0x3289680dD4d6C10bb19b899729cda5eEF58AEfF1",
  3000: "0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50",
  10000: "0x6418EEC70f50913ff0d756B48d32Ce7C02b47C47",
} as const;

export const SEPOLIA_WETH_USDC_FEES = [3000, 500, 10000, 100] as const;
export const DEFAULT_SWAP_FEE = 3000;
export const DEFAULT_SWAP_ETH = "0.01";
/** 5% below the quoted output. A zero minimum is refused; the swap is not sent. */
export const SWAP_SLIPPAGE_BPS = 500;

export const isPriorClearanceCard = (address?: string) =>
  Boolean(address) && address!.toLowerCase() === PRIOR_SEPOLIA_CLEARANCE_CARD.toLowerCase();

/** Verified cards on the new Sepolia deployment may pay Merchant A and the SwapRouter. Prepaid stays merchant-only. */
export const verifiedAllowlist = (chainId: number, cardAddress: string | undefined, merchant: Address): Address[] => {
  if (chainId === sepolia.id && cardAddress && !isPriorClearanceCard(cardAddress)) {
    return [merchant, SEPOLIA_SWAP_ROUTER_02];
  }
  return [merchant];
};
