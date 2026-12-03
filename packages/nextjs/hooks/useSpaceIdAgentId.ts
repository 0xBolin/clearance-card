"use client";

import { useEffect, useState } from "react";
import { type Address, createPublicClient, http } from "viem";
import { bsc } from "viem/chains";
import { BSC_RPC_URL, SPACE_ID_AGENT_ABI, SPACE_ID_AGENT_NFT } from "~~/utils/clearance/constants";

export type SpaceIdAgentIdState = {
  loading: boolean;
  handle: string | null;
  error: string | null;
};

export const useSpaceIdAgentId = (address?: Address) => {
  const [state, setState] = useState<SpaceIdAgentIdState>({ loading: Boolean(address), handle: null, error: null });

  useEffect(() => {
    if (!address) {
      setState({ loading: false, handle: null, error: null });
      return;
    }

    let cancelled = false;
    setState({ loading: true, handle: null, error: null });

    const client = createPublicClient({
      chain: bsc,
      transport: http(BSC_RPC_URL),
    });

    const run = async () => {
      try {
        const balance = await client.readContract({
          address: SPACE_ID_AGENT_NFT,
          abi: SPACE_ID_AGENT_ABI,
          functionName: "balanceOf",
          args: [address],
        });
        if (balance === 0n) {
          if (!cancelled) setState({ loading: false, handle: null, error: null });
          return;
        }
        const handle = await client.readContract({
          address: SPACE_ID_AGENT_NFT,
          abi: SPACE_ID_AGENT_ABI,
          functionName: "handleOf",
          args: [address],
        });
        if (!cancelled) setState({ loading: false, handle: handle || null, error: null });
      } catch (error) {
        const message = error instanceof Error ? error.message : "BNB Chain read failed";
        if (!cancelled) setState({ loading: false, handle: null, error: message });
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [address]);

  return state;
};
