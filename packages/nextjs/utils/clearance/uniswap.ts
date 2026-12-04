import { type Address, type Hex, type PublicClient, encodeFunctionData, formatUnits } from "viem";
import {
  DEFAULT_SWAP_FEE,
  SEPOLIA_QUOTER_V2,
  SEPOLIA_SWAP_ROUTER_02,
  SEPOLIA_USDC,
  SEPOLIA_USDC_DECIMALS,
  SEPOLIA_WETH,
  SEPOLIA_WETH_USDC_FEES,
  SEPOLIA_WETH_USDC_POOLS,
  SWAP_SLIPPAGE_BPS,
} from "~~/utils/clearance/constants";

const quoterV2Abi = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "tokenOut", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "fee", type: "uint24" },
          { name: "sqrtPriceLimitX96", type: "uint160" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "sqrtPriceX96After", type: "uint160" },
      { name: "initializedTicksCrossed", type: "uint32" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

const swapRouter02Abi = [
  {
    type: "function",
    name: "exactInputSingle",
    stateMutability: "payable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "tokenOut", type: "address" },
          { name: "fee", type: "uint24" },
          { name: "recipient", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "amountOutMinimum", type: "uint256" },
          { name: "sqrtPriceLimitX96", type: "uint160" },
        ],
      },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
] as const;

export const erc20BalanceAbi = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

export type SwapQuote = {
  fee: number;
  pool: Address;
  amountIn: bigint;
  amountOut: bigint;
  amountOutMinimum: bigint;
};

export const formatUsdc = (amount: bigint) => `${formatUnits(amount, SEPOLIA_USDC_DECIMALS)} USDC`;

export const encodeWethToUsdcSwap = (recipient: Address, amountIn: bigint, amountOutMinimum: bigint, fee: number) =>
  encodeFunctionData({
    abi: swapRouter02Abi,
    functionName: "exactInputSingle",
    args: [
      {
        tokenIn: SEPOLIA_WETH,
        tokenOut: SEPOLIA_USDC,
        fee,
        recipient,
        amountIn,
        amountOutMinimum,
        sqrtPriceLimitX96: 0n,
      },
    ],
  });

const amountOutOf = (result: readonly [bigint, bigint, number, bigint] | { amountOut: bigint }): bigint => {
  if ("amountOut" in result) return result.amountOut;
  return result[0];
};

/**
 * Quote 0.01 ETH (or `amountIn`) against every live WETH/USDC fee tier and keep the best output.
 * Returns null when every quoter call fails or the 5% slippage floor rounds to zero.
 */
export const quoteBestWethToUsdc = async (publicClient: PublicClient, amountIn: bigint): Promise<SwapQuote | null> => {
  let best: SwapQuote | null = null;
  for (const fee of SEPOLIA_WETH_USDC_FEES) {
    try {
      const simulated = await publicClient.simulateContract({
        address: SEPOLIA_QUOTER_V2,
        abi: quoterV2Abi,
        functionName: "quoteExactInputSingle",
        args: [
          {
            tokenIn: SEPOLIA_WETH,
            tokenOut: SEPOLIA_USDC,
            amountIn,
            fee,
            sqrtPriceLimitX96: 0n,
          },
        ],
      });
      const amountOut = amountOutOf(simulated.result);
      const amountOutMinimum = (amountOut * BigInt(10_000 - SWAP_SLIPPAGE_BPS)) / 10_000n;
      if (amountOut === 0n || amountOutMinimum === 0n) continue;
      if (!best || amountOut > best.amountOut) {
        best = {
          fee,
          pool: SEPOLIA_WETH_USDC_POOLS[fee],
          amountIn,
          amountOut,
          amountOutMinimum,
        };
      }
    } catch {
      // This fee tier did not quote. Try the next live pool.
    }
  }
  return best;
};

export const routerAddress = SEPOLIA_SWAP_ROUTER_02;
export const defaultFeePool = SEPOLIA_WETH_USDC_POOLS[DEFAULT_SWAP_FEE];

export type SwapCall = {
  to: Address;
  data: Hex;
  quote: SwapQuote;
};

export const buildSwapCall = (recipient: Address, quote: SwapQuote): SwapCall => ({
  to: SEPOLIA_SWAP_ROUTER_02,
  quote,
  data: encodeWethToUsdcSwap(recipient, quote.amountIn, quote.amountOutMinimum, quote.fee),
});
