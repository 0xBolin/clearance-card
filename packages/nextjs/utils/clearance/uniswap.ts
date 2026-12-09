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
  {
    type: "function",
    name: "unwrapWETH9",
    stateMutability: "payable",
    inputs: [
      { name: "amountMinimum", type: "uint256" },
      { name: "recipient", type: "address" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "multicall",
    stateMutability: "payable",
    inputs: [{ name: "data", type: "bytes[]" }],
    outputs: [{ name: "results", type: "bytes[]" }],
  },
] as const;

/** Uniswap Payments recipient that keeps the swap output on the router for the next call. */
export const UNISWAP_ADDRESS_THIS = "0x0000000000000000000000000000000000000002" as Address;

export const swapRouterAbi = swapRouter02Abi;

export const erc20BalanceAbi = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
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

const encodeExactInputSingle = (
  tokenIn: Address,
  tokenOut: Address,
  recipient: Address,
  amountIn: bigint,
  amountOutMinimum: bigint,
  fee: number,
) =>
  encodeFunctionData({
    abi: swapRouter02Abi,
    functionName: "exactInputSingle",
    args: [
      {
        tokenIn,
        tokenOut,
        fee,
        recipient,
        amountIn,
        amountOutMinimum,
        sqrtPriceLimitX96: 0n,
      },
    ],
  });

export const encodeWethToUsdcSwap = (recipient: Address, amountIn: bigint, amountOutMinimum: bigint, fee: number) =>
  encodeExactInputSingle(SEPOLIA_WETH, SEPOLIA_USDC, recipient, amountIn, amountOutMinimum, fee);

const amountOutOf = (result: readonly [bigint, bigint, number, bigint] | { amountOut: bigint }): bigint => {
  if ("amountOut" in result) return result.amountOut;
  return result[0];
};

/**
 * Quote `amountIn` of tokenIn against every live WETH/USDC fee tier and keep the best output.
 * Returns null when every quoter call fails or the 5% slippage floor rounds to zero.
 */
const quoteBestSingle = async (
  publicClient: PublicClient,
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
): Promise<SwapQuote | null> => {
  let best: SwapQuote | null = null;
  for (const fee of SEPOLIA_WETH_USDC_FEES) {
    try {
      const simulated = await publicClient.simulateContract({
        address: SEPOLIA_QUOTER_V2,
        abi: quoterV2Abi,
        functionName: "quoteExactInputSingle",
        args: [
          {
            tokenIn,
            tokenOut,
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

export const quoteBestWethToUsdc = (publicClient: PublicClient, amountIn: bigint) =>
  quoteBestSingle(publicClient, SEPOLIA_WETH, SEPOLIA_USDC, amountIn);

export const quoteBestUsdcToWeth = (publicClient: PublicClient, amountIn: bigint) =>
  quoteBestSingle(publicClient, SEPOLIA_USDC, SEPOLIA_WETH, amountIn);

/**
 * USDC to ETH through SwapRouter02. The swap pays the router, then unwraps WETH to `wallet`.
 * This is the wallet's own token. It does not call the card.
 */
export const buildUsdcToEthMulticall = (wallet: Address, quote: SwapQuote): Hex[] => {
  const exactInput = encodeExactInputSingle(
    SEPOLIA_USDC,
    SEPOLIA_WETH,
    UNISWAP_ADDRESS_THIS,
    quote.amountIn,
    quote.amountOutMinimum,
    quote.fee,
  );
  const unwrap = encodeFunctionData({
    abi: swapRouter02Abi,
    functionName: "unwrapWETH9",
    args: [quote.amountOutMinimum, wallet],
  });
  return [exactInput, unwrap];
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
