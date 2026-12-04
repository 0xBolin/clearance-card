"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Address } from "@scaffold-ui/components";
import { type Address as AddressType, type Hex, formatEther, keccak256, parseEther, stringToHex } from "viem";
import { hardhat, sepolia } from "viem/chains";
import { useAccount, usePublicClient } from "wagmi";
import styles from "~~/app/_components/product.module.css";
import {
  useScaffoldContract,
  useScaffoldReadContract,
  useScaffoldWriteContract,
  useTargetNetwork,
} from "~~/hooks/scaffold-eth";
import {
  DEFAULT_SWAP_ETH,
  PRIOR_SEPOLIA_CLEARANCE_CARD,
  SEPOLIA_SWAP_ROUTER_02,
  SEPOLIA_UNIVERSAL_ROUTER,
  SEPOLIA_USDC,
  isPriorClearanceCard,
} from "~~/utils/clearance/constants";
import { formatExpiry, kindLabel, laneLabel, policyMessage } from "~~/utils/clearance/format";
import {
  type SwapQuote,
  buildSwapCall,
  erc20BalanceAbi,
  formatUsdc,
  quoteBestWethToUsdc,
} from "~~/utils/clearance/uniswap";
import { getBlockExplorerTxLink } from "~~/utils/scaffold-eth";

type TraceLine = { label: string; detail: string; tone: "ok" | "err" | "info" | "wait" };
type Busy = null | "swap" | "over" | "unlisted" | "replay";
type IdentityData = { verified: boolean; kind: number; label: string };
type CardData = {
  holder: AddressType;
  cap: bigint;
  spent: bigint;
  balance: bigint;
  expiry: bigint;
  allowlist: readonly AddressType[];
  lane: number;
  identityKind: number;
  identityLabel: string;
  issued: boolean;
};

const identityFrom = (data: unknown): IdentityData => {
  if (!data) return { verified: false, kind: 0, label: "" };
  if (Array.isArray(data)) {
    return { verified: Boolean(data[0]), kind: Number(data[1]), label: String(data[2] ?? "") };
  }
  const row = data as IdentityData;
  return { verified: Boolean(row.verified), kind: Number(row.kind), label: row.label ?? "" };
};

const cardFrom = (data: unknown): CardData | undefined => {
  if (!data) return undefined;
  const row = data as CardData;
  if (!row.issued) return undefined;
  return row;
};

const listed = (allowlist: readonly AddressType[] | undefined, target: AddressType) =>
  Boolean(allowlist?.some(item => item.toLowerCase() === target.toLowerCase()));

const HashLink = ({ hash, chainId, isLocal }: { hash: Hex; chainId: number; isLocal: boolean }) => {
  if (isLocal) {
    return (
      <Link href={`/blockexplorer/transaction/${hash}`} className="link link-primary break-all">
        {hash}
      </Link>
    );
  }
  const href = getBlockExplorerTxLink(chainId, hash);
  return (
    <a href={href || undefined} className="link link-primary break-all" target="_blank" rel="noreferrer">
      {hash}
    </a>
  );
};

/**
 * Visible agent loop. The actor is the ENS (or mock ENS) label on the card verifier.
 * On Sepolia, after the updated card is deployed, the agent swaps 0.01 ETH for USDC
 * through SwapRouter02. On Anvil there is no pool, so the same trace settles a payment
 * to Merchant A and says so. The prior Sepolia card cannot forward calldata; that path
 * quotes and then stops.
 */
export type AgentOutcome = { hash?: Hex; summary?: string };

export const AgentTrade = ({
  merchantAddress,
  onOutcome,
}: {
  merchantAddress: AddressType;
  onOutcome?: (outcome: AgentOutcome) => void;
}) => {
  const { address: connectedAddress } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const isLocalNetwork = targetNetwork.id === hardhat.id;
  const isSepolia = targetNetwork.id === sepolia.id;
  const publicClient = usePublicClient({ chainId: sepolia.id });

  const { data: deployedCard } = useScaffoldContract({ contractName: "ClearanceCard" });
  const cardAddress = deployedCard?.address;
  const priorCard = isPriorClearanceCard(cardAddress);
  const canRoute = isSepolia && Boolean(cardAddress) && !priorCard;

  const { writeContractAsync: writeCard } = useScaffoldWriteContract({ contractName: "ClearanceCard" });
  const { data: identityRaw } = useScaffoldReadContract({
    contractName: "ClearanceCard",
    functionName: "identityOf",
    args: [connectedAddress],
  });
  const { data: cardIds, refetch: refetchCardIds } = useScaffoldReadContract({
    contractName: "ClearanceCard",
    functionName: "getCardIds",
    args: [connectedAddress],
  });
  const cardId = cardIds && cardIds.length > 0 ? cardIds[cardIds.length - 1] : undefined;
  const { data: cardRaw, refetch: refetchCard } = useScaffoldReadContract({
    contractName: "ClearanceCard",
    functionName: "getCard",
    args: [cardId],
  });

  const identity = identityFrom(identityRaw);
  const issuedCard = cardFrom(cardRaw);
  const agentName = identity.verified && identity.label ? identity.label : "unverified agent";
  const routerOnCard = listed(issuedCard?.allowlist, SEPOLIA_SWAP_ROUTER_02);

  const [busy, setBusy] = useState<Busy>(null);
  const [trace, setTrace] = useState<TraceLine[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [settlementId, setSettlementId] = useState<Hex | undefined>();
  const [settlementHash, setSettlementHash] = useState<Hex | undefined>();
  const [receivedLabel, setReceivedLabel] = useState<string | undefined>();

  useEffect(() => {
    if (!onOutcome) return;
    if (!settlementHash && !notice) return;
    onOutcome({ hash: settlementHash, summary: notice ?? undefined });
  }, [onOutcome, settlementHash, notice]);

  const readCheck = async (fn: "checkIssueVerified" | "checkPay" | "checkPayWithCall", args: unknown[]) => {
    if (!deployedCard) throw new Error("ClearanceCard is not deployed. Did you run yarn deploy?");
    const reader = deployedCard as unknown as { read: Record<string, (args: unknown[]) => Promise<unknown>> };
    const result = (await reader.read[fn](args)) as { allowed: boolean; reason: string } | [boolean, string];
    if (Array.isArray(result)) return { allowed: Boolean(result[0]), reason: String(result[1] ?? "") };
    return { allowed: Boolean(result.allowed), reason: String(result.reason ?? "") };
  };

  const refresh = async () => {
    await Promise.all([refetchCardIds(), refetchCard()]);
  };

  const run = async (key: Busy, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (error) {
      const text = policyMessage(error);
      setNotice(text);
      setTrace(current => (current ? [...current, { label: "Stopped", detail: text, tone: "err" }] : current));
    } finally {
      setBusy(null);
    }
  };

  const requireHolder = () => {
    if (!connectedAddress) throw new Error("Connect the agent wallet first.");
    return connectedAddress;
  };

  const identityRefusal = async (holder: AddressType) => {
    const cap = issuedCard?.cap ?? parseEther("0.1");
    const allowlist = issuedCard?.allowlist?.length ? [...issuedCard.allowlist] : [merchantAddress];
    const check = await readCheck("checkIssueVerified", [
      holder,
      cap > 0n ? cap : parseEther("0.1"),
      BigInt(24 * 3600),
      allowlist,
    ]);
    return check.reason || "Request rejected: no registered ENS name or .ai Agent ID";
  };

  const quoteSwap = async (amount: bigint): Promise<SwapQuote> => {
    if (!publicClient) throw new Error("Sepolia RPC is not configured, so a quote cannot be fetched.");
    const quote = await quoteBestWethToUsdc(publicClient, amount);
    if (!quote) {
      throw new Error(
        "Uniswap QuoterV2 returned no WETH/USDC output on Sepolia. No swap was sent and no price was invented.",
      );
    }
    return quote;
  };

  const usdcBalance = async (holder: AddressType) => {
    if (!publicClient) return 0n;
    return publicClient.readContract({
      address: SEPOLIA_USDC,
      abi: erc20BalanceAbi,
      functionName: "balanceOf",
      args: [holder],
    });
  };

  const runAgent = () =>
    run("swap", async () => {
      const holder = requireHolder();
      const lines: TraceLine[] = [];
      const showLines = (extra?: TraceLine) => {
        const next = extra ? [...lines, extra] : [...lines];
        setTrace(next);
      };

      if (!identity.verified) {
        const reason = await identityRefusal(holder);
        lines.push({ label: "1. Identity", detail: `${agentName}: ${reason}`, tone: "err" });
        showLines();
        setNotice(reason);
        return;
      }
      lines.push({
        label: "1. Identity",
        detail: `${agentName} passed the card verifier (${kindLabel(identity.kind, identity.label)}).`,
        tone: "ok",
      });

      if (cardId === undefined || !issuedCard) {
        lines.push({
          label: "2. Card",
          detail: "No card yet. Issue a verified card before the agent trades.",
          tone: "err",
        });
        showLines();
        setNotice("Issue a verified card before the agent trades.");
        return;
      }

      const amount = parseEther(DEFAULT_SWAP_ETH);
      const nextId = keccak256Id(holder, cardId);
      const remaining = issuedCard.cap - issuedCard.spent;
      lines.push({
        label: "2. Card",
        detail: `Card #${cardId.toString()} · ${laneLabel(issuedCard.lane)} · remaining ${formatEther(remaining)} ETH · expires ${formatExpiry(issuedCard.expiry)} · router ${routerOnCard ? "allowlisted" : "not allowlisted"}.`,
        tone: "ok",
      });

      if (!isSepolia) {
        lines.push({
          label: "3. Quote",
          detail: "Anvil has no Uniswap pool. This step does not invent a swap price.",
          tone: "info",
        });
        lines.push({
          label: "4. Propose",
          detail: `${agentName} falls back to a clearance payment of ${DEFAULT_SWAP_ETH} ETH to Merchant A. This is not a swap.`,
          tone: "info",
        });
        const check = await readCheck("checkPay", [cardId, holder, merchantAddress, amount, nextId]);
        if (!check.allowed) {
          lines.push({ label: "5. Sign", detail: check.reason, tone: "err" });
          showLines();
          setNotice(check.reason);
          return;
        }
        lines.push({
          label: "5. Sign",
          detail: `Waiting for ${agentName} to sign pay() to Merchant A.`,
          tone: "wait",
        });
        showLines();
        const hash = await writeCard({ functionName: "pay", args: [cardId, merchantAddress, amount, nextId] });
        await refresh();
        if (!hash) throw new Error("The wallet returned no settlement hash.");
        setSettlementId(nextId);
        setSettlementHash(hash);
        setReceivedLabel(undefined);
        lines.push({
          label: "6. Settlement",
          detail: `Payment fallback settled. Hash ${hash}. Settlement id ${nextId}.`,
          tone: "ok",
        });
        showLines();
        setNotice(
          `${agentName} settled ${DEFAULT_SWAP_ETH} ETH to Merchant A. Anvil has no liquid Uniswap pool, so this was not a swap.`,
        );
        return;
      }

      const quote = await quoteSwap(amount);
      lines.push({
        label: "3. Quote",
        detail: `${DEFAULT_SWAP_ETH} ETH → ${formatUsdc(quote.amountOut)} on the ${quote.fee / 10_000}% WETH/USDC pool ${quote.pool}. Minimum accepted ${formatUsdc(quote.amountOutMinimum)} (5% slippage).`,
        tone: "ok",
      });
      lines.push({
        label: "4. Propose",
        detail: `${agentName} proposes: swap ${DEFAULT_SWAP_ETH} ETH for USDC.`,
        tone: "ok",
      });

      if (priorCard) {
        lines.push({
          label: "5. Sign",
          detail: `Refused to broadcast. Sepolia Clearance Card ${PRIOR_SEPOLIA_CLEARANCE_CARD} is the prior deployment: pay() sends ETH and cannot forward swap calldata. Deploy DeployClearanceCardSepolia.s.sol, record the new address, then issue a card that allowlists SwapRouter02. No swap was sent.`,
          tone: "err",
        });
        showLines();
        setNotice(
          "The live Sepolia card is the prior pay()-only deployment. The quote above is real. The swap was not broadcast.",
        );
        return;
      }

      const swap = buildSwapCall(holder, quote);
      const check = await readCheck("checkPayWithCall", [cardId, holder, swap.to, amount, nextId, swap.data]);
      if (!check.allowed) {
        lines.push({ label: "5. Sign", detail: check.reason, tone: "err" });
        showLines();
        setNotice(check.reason);
        return;
      }
      lines.push({
        label: "5. Sign",
        detail: `Waiting for ${agentName} to sign payWithCall to SwapRouter02.`,
        tone: "wait",
      });
      showLines();

      const before = await usdcBalance(holder);
      const hash = await writeCard({
        functionName: "payWithCall",
        args: [cardId, swap.to, amount, nextId, swap.data],
      });
      await refresh();
      if (!hash) throw new Error("The wallet returned no settlement hash.");
      const after = await usdcBalance(holder);
      const received = after > before ? after - before : 0n;
      setSettlementId(nextId);
      setSettlementHash(hash);
      setReceivedLabel(formatUsdc(received));
      lines.push({
        label: "6. Settlement",
        detail: `Swap settled. Received ${formatUsdc(received)}. Hash ${hash}. Settlement id ${nextId}.`,
        tone: "ok",
      });
      showLines();
      setNotice(`${agentName} swapped ${DEFAULT_SWAP_ETH} ETH for ${formatUsdc(received)}.`);
    });

  const refuseOverCap = () =>
    run("over", async () => {
      const holder = requireHolder();
      if (!identity.verified) {
        const reason = await identityRefusal(holder);
        setTrace([{ label: "1. Identity", detail: reason, tone: "err" }]);
        setNotice(reason);
        return;
      }
      if (cardId === undefined || !issuedCard) throw new Error("Issue a card first.");
      const over = issuedCard.cap - issuedCard.spent + 1n;
      const id = keccak256Id(holder, cardId);
      const target = canRoute && routerOnCard ? SEPOLIA_SWAP_ROUTER_02 : merchantAddress;
      const check = canRoute
        ? await readCheck("checkPayWithCall", [cardId, holder, target, over, id, "0x01"])
        : await readCheck("checkPay", [cardId, holder, target, over, id]);
      const reason = check.reason || "Payment would exceed the card's spending cap";
      setTrace([
        {
          label: "Over cap",
          detail: `${agentName} tried to move ${formatEther(over)} ETH. ${reason}`,
          tone: "err",
        },
      ]);
      setNotice(reason);
    });

  const refuseUnlistedRouter = () =>
    run("unlisted", async () => {
      const holder = requireHolder();
      if (!identity.verified) {
        const reason = await identityRefusal(holder);
        setTrace([{ label: "1. Identity", detail: reason, tone: "err" }]);
        setNotice(reason);
        return;
      }
      if (cardId === undefined || !issuedCard) throw new Error("Issue a card first.");
      const amount = parseEther(DEFAULT_SWAP_ETH);
      const id = keccak256Id(holder, cardId);
      const check = canRoute
        ? await readCheck("checkPayWithCall", [cardId, holder, SEPOLIA_UNIVERSAL_ROUTER, amount, id, "0x01"])
        : await readCheck("checkPay", [cardId, holder, SEPOLIA_UNIVERSAL_ROUTER, amount, id]);
      const reason = check.reason || "Payee is not on this card's allowlist";
      setTrace([
        {
          label: "Router not allowlisted",
          detail: `${agentName} tried Universal Router ${SEPOLIA_UNIVERSAL_ROUTER}. ${reason}`,
          tone: "err",
        },
      ]);
      setNotice(reason);
    });

  const replay = () =>
    run("replay", async () => {
      const holder = requireHolder();
      if (cardId === undefined || !issuedCard) throw new Error("Issue a card first.");
      if (!settlementId || !settlementHash) {
        throw new Error("Complete an agent settlement first so there is an id to replay.");
      }
      const amount = parseEther(DEFAULT_SWAP_ETH);
      const target = canRoute ? SEPOLIA_SWAP_ROUTER_02 : merchantAddress;
      const check = canRoute
        ? await readCheck("checkPayWithCall", [cardId, holder, target, amount, settlementId, "0x01"])
        : await readCheck("checkPay", [cardId, holder, target, amount, settlementId]);
      const reason = check.reason || "This settlement id was already used; refusing a duplicate debit";
      setTrace([{ label: "Replay", detail: `${agentName}: ${reason}`, tone: "err" }]);
      setNotice(reason);
    });

  const plan: TraceLine[] = [
    { label: "1. Identity", detail: `Check ${agentName} on the card verifier.`, tone: "info" },
    { label: "2. Card", detail: "Check cap, expiry, and the allowlist.", tone: "info" },
    {
      label: "3. Quote",
      detail: isSepolia
        ? "Fetch a live Uniswap v3 quote: 0.01 ETH for USDC."
        : "Anvil has no Uniswap pool. No quote is invented.",
      tone: "info",
    },
    {
      label: "4. Propose",
      detail: canRoute
        ? `${agentName} proposes: swap ${DEFAULT_SWAP_ETH} ETH for USDC.`
        : isSepolia
          ? `${agentName} can quote the pool. The prior card cannot send the swap.`
          : `${agentName} proposes a ${DEFAULT_SWAP_ETH} ETH payment to Merchant A.`,
      tone: "info",
    },
    { label: "5. Sign", detail: `Wait for ${agentName}'s connected wallet to sign.`, tone: "wait" },
    { label: "6. Settlement", detail: "Show the settlement hash. Sepolia hashes open on Etherscan.", tone: "info" },
  ];
  const visibleTrace = trace ?? plan;

  return (
    <section className={`${styles.ticket} ${styles.ticketFeatured}`}>
      <div>
        <h2 className={styles.ticketTitle}>3. Agent trade</h2>
        <div className={styles.actor} data-verified={identity.verified ? "yes" : "no"}>
          <div className={styles.actorKicker}>Agent</div>
          <div className={styles.actorName}>{agentName}</div>
          <p className={styles.actorNote}>
            {identity.verified
              ? `${kindLabel(identity.kind, identity.label)} holds the clearance card and is the actor for this trade.`
              : "This wallet is unverified. The agent swap uses the same identity gate as issuing a verified card."}
            {connectedAddress ? (
              <>
                {" "}
                Wallet <Address address={connectedAddress} chain={targetNetwork} />
              </>
            ) : null}
          </p>
        </div>
        <p className="text-sm">
          {canRoute
            ? "A verified card on the updated Sepolia deployment allowlists Merchant A and Uniswap SwapRouter02. The agent swaps 0.01 ETH for USDC. USDC is paid to the agent wallet. Prepaid cards stay single-payee and cannot name the router."
            : isSepolia
              ? `This page is still pointed at the prior Clearance Card ${PRIOR_SEPOLIA_CLEARANCE_CARD}, which can pay Merchant A but cannot forward swap calldata. The quote is live. The swap is not sent until a new card is deployed and this address changes.`
              : "Anvil has no liquid Uniswap pool. The agent trace still runs, then settles 0.01 ETH to Merchant A through pay(). That fallback is a payment, not a swap."}
        </p>
        <ol className={styles.traceList}>
          {visibleTrace.map(line => (
            <li key={line.label} className={styles.trace} data-tone={line.tone}>
              <span className={styles.traceLabel}>{line.label}. </span>
              <span className="break-all">{line.detail}</span>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" disabled={busy !== null} onClick={runAgent}>
            {busy === "swap" ? "Agent working…" : `Run ${agentName}`}
          </button>
          <button className="btn btn-outline btn-error" disabled={busy !== null} onClick={refuseOverCap}>
            {busy === "over" ? "Checking…" : "Agent tries over cap"}
          </button>
          <button className="btn btn-outline btn-error" disabled={busy !== null} onClick={refuseUnlistedRouter}>
            {busy === "unlisted" ? "Checking…" : "Agent tries a router that is not allowlisted"}
          </button>
          <button className="btn btn-outline" disabled={busy !== null || !settlementHash} onClick={replay}>
            {busy === "replay" ? "Replaying…" : "Replay the agent settlement id"}
          </button>
        </div>
        {notice && <div className="text-sm whitespace-pre-wrap break-words">{notice}</div>}
        {settlementHash && (
          <div className={`${styles.inset} text-sm space-y-1`}>
            <div>
              Settlement hash: <HashLink hash={settlementHash} chainId={targetNetwork.id} isLocal={isLocalNetwork} />
            </div>
            {settlementId && <div className="break-all opacity-70">Settlement id {settlementId}</div>}
            {receivedLabel && (
              <div>
                USDC received by {agentName}: {receivedLabel}
              </div>
            )}
          </div>
        )}
        <div className={styles.fine}>
          SwapRouter02 {SEPOLIA_SWAP_ROUTER_02} · default pool fee 0.3% · USDC {SEPOLIA_USDC}
        </div>
      </div>
    </section>
  );
};

const keccak256Id = (holder: AddressType, cardId: bigint): Hex =>
  keccak256(stringToHex(`agent:${holder}:${cardId.toString()}:${Date.now()}:${crypto.randomUUID()}`));
