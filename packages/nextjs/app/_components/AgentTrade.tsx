"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Address } from "@scaffold-ui/components";
import {
  type Address as AddressType,
  type Hex,
  formatEther,
  keccak256,
  parseEther,
  parseUnits,
  stringToHex,
} from "viem";
import { hardhat, sepolia } from "viem/chains";
import { useAccount, usePublicClient, useReadContract, useWriteContract } from "wagmi";
import styles from "~~/app/_components/product.module.css";
import {
  useScaffoldContract,
  useScaffoldReadContract,
  useScaffoldWriteContract,
  useTargetNetwork,
  useTransactor,
} from "~~/hooks/scaffold-eth";
import {
  DEFAULT_SWAP_ETH,
  PRIOR_SEPOLIA_CLEARANCE_CARD,
  SEPOLIA_SWAP_ROUTER_02,
  SEPOLIA_UNIVERSAL_ROUTER,
  SEPOLIA_USDC,
  SEPOLIA_USDC_DECIMALS,
  isPriorClearanceCard,
} from "~~/utils/clearance/constants";
import { formatExpiry, kindLabel, laneLabel, policyMessage } from "~~/utils/clearance/format";
import {
  type SwapQuote,
  buildSwapCall,
  buildUsdcToEthMulticall,
  erc20BalanceAbi,
  formatUsdc,
  quoteBestUsdcToWeth,
  quoteBestWethToUsdc,
  swapRouterAbi,
} from "~~/utils/clearance/uniswap";
import { getBlockExplorerTxLink } from "~~/utils/scaffold-eth";

type TraceLine = { label: string; detail: string; tone: "ok" | "err" | "info" | "wait" };
type Busy = null | "swap" | "over" | "unlisted" | "replay" | "reverse";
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
  const { writeContractAsync: writeWallet } = useWriteContract();
  const writeTx = useTransactor();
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
  const [usdcInput, setUsdcInput] = useState("");
  const [reverseQuote, setReverseQuote] = useState<SwapQuote | undefined>();
  const [reverseHash, setReverseHash] = useState<Hex | undefined>();
  const [reverseEthLabel, setReverseEthLabel] = useState<string | undefined>();
  const [reverseNote, setReverseNote] = useState<string | null>(null);
  const { data: sepoliaUsdcBalance, refetch: refetchSepoliaUsdc } = useReadContract({
    address: SEPOLIA_USDC,
    abi: erc20BalanceAbi,
    functionName: "balanceOf",
    args: connectedAddress ? [connectedAddress] : undefined,
    chainId: sepolia.id,
    query: { enabled: Boolean(connectedAddress) },
  });

  useEffect(() => {
    if (!onOutcome) return;
    if (!settlementHash && !notice) return;
    onOutcome({ hash: settlementHash, summary: notice ?? undefined });
  }, [onOutcome, settlementHash, notice]);

  const readCheck = async (fn: "checkIssueVerified" | "checkPay" | "checkPayWithCall", args: unknown[]) => {
    if (!deployedCard)
      throw new Error("No card contract on this network. On the local chain, run yarn deploy and reload.");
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
    if (!connectedAddress) throw new Error("Connect a wallet first.");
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
    return check.reason || "This wallet has no verified name, so a verified card is refused.";
  };

  const quoteSwap = async (amount: bigint): Promise<SwapQuote> => {
    if (!publicClient) throw new Error("Sepolia is not connected, so a price cannot be fetched.");
    const quote = await quoteBestWethToUsdc(publicClient, amount);
    if (!quote) {
      throw new Error("Uniswap returned no USDC amount for this swap. No swap was sent, and no price was made up.");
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
        detail: `${agentName} is verified (${kindLabel(identity.kind, identity.label)}).`,
        tone: "ok",
      });

      if (cardId === undefined || !issuedCard) {
        lines.push({
          label: "2. Card",
          detail: "No card yet. Issue a verified card before this trade.",
          tone: "err",
        });
        showLines();
        setNotice("Issue a verified card before this trade.");
        return;
      }

      const amount = parseEther(DEFAULT_SWAP_ETH);
      const nextId = keccak256Id(holder, cardId);
      const remaining = issuedCard.cap - issuedCard.spent;
      lines.push({
        label: "2. Card",
        detail: `Card #${cardId.toString()} · ${laneLabel(issuedCard.lane)} · ${formatEther(remaining)} ETH left · expires ${formatExpiry(issuedCard.expiry)} · router ${routerOnCard ? "allowed" : "not allowed"}.`,
        tone: "ok",
      });

      if (!isSepolia) {
        lines.push({
          label: "3. Quote",
          detail: "There is no Uniswap pool on this chain. No price is invented.",
          tone: "info",
        });
        lines.push({
          label: "4. Propose",
          detail: `${agentName} will pay ${DEFAULT_SWAP_ETH} ETH to Merchant A instead. This is not a swap.`,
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
          detail: `Waiting for ${agentName} to sign the payment to Merchant A.`,
          tone: "wait",
        });
        showLines();
        const hash = await writeCard({ functionName: "pay", args: [cardId, merchantAddress, amount, nextId] });
        await refresh();
        if (!hash) throw new Error("The wallet returned no transaction hash.");
        setSettlementId(nextId);
        setSettlementHash(hash);
        setReceivedLabel(undefined);
        lines.push({
          label: "6. Result",
          detail: `Payment sent to Merchant A. Transaction hash ${hash}. Settlement id ${nextId}.`,
          tone: "ok",
        });
        showLines();
        setNotice(
          `${agentName} paid ${DEFAULT_SWAP_ETH} ETH to Merchant A. There is no Uniswap pool on this chain, so this was a payment, not a swap.`,
        );
        return;
      }

      const quote = await quoteSwap(amount);
      lines.push({
        label: "3. Quote",
        detail: `${DEFAULT_SWAP_ETH} ETH for ${formatUsdc(quote.amountOut)} USDC. Pool fee ${quote.fee / 10_000}%. At least ${formatUsdc(quote.amountOutMinimum)} (5% slippage). Pool ${quote.pool}.`,
        tone: "ok",
      });
      lines.push({
        label: "4. Propose",
        detail: `${agentName} proposes a swap of ${DEFAULT_SWAP_ETH} ETH for USDC.`,
        tone: "ok",
      });

      if (priorCard) {
        lines.push({
          label: "5. Sign",
          detail: "Swap not sent. This card can pay Merchant A. It cannot forward the swap.",
          tone: "err",
        });
        showLines();
        setNotice("This card can pay, but it cannot forward a swap. The price above is real. The swap was not sent.");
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
        detail: `Waiting for ${agentName} to sign the swap.`,
        tone: "wait",
      });
      showLines();

      const before = await usdcBalance(holder);
      const hash = await writeCard({
        functionName: "payWithCall",
        args: [cardId, swap.to, amount, nextId, swap.data],
      });
      await refresh();
      if (!hash) throw new Error("The wallet returned no transaction hash.");
      const after = await usdcBalance(holder);
      const received = after > before ? after - before : 0n;
      setSettlementId(nextId);
      setSettlementHash(hash);
      setReceivedLabel(formatUsdc(received));
      lines.push({
        label: "6. Result",
        detail: `Swap finished. Received ${formatUsdc(received)}. Transaction hash ${hash}. Settlement id ${nextId}.`,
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
      const reason = check.reason || "This address is not on the card's payee list";
      setTrace([
        {
          label: "Payee not allowed",
          detail: `${agentName} tried ${SEPOLIA_UNIVERSAL_ROUTER}. That address is not on this card's list. ${reason}`,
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
        throw new Error("Finish the trade first. Replay needs its transaction hash.");
      }
      const amount = parseEther(DEFAULT_SWAP_ETH);
      const target = canRoute ? SEPOLIA_SWAP_ROUTER_02 : merchantAddress;
      const check = canRoute
        ? await readCheck("checkPayWithCall", [cardId, holder, target, amount, settlementId, "0x01"])
        : await readCheck("checkPay", [cardId, holder, target, amount, settlementId]);
      const reason = check.reason || "This payment was already used. The card will not charge it again.";
      setTrace([{ label: "Replay", detail: `${agentName}: ${reason}`, tone: "err" }]);
      setNotice(reason);
    });

  const swapUsdcBack = async () => {
    if (!isSepolia) {
      setReverseNote("There is no Uniswap pool on this chain. No price is invented.");
      setReverseQuote(undefined);
      return;
    }
    const holder = connectedAddress;
    if (!holder) {
      setReverseNote("Connect a wallet first.");
      return;
    }
    if (!publicClient) {
      setReverseNote("Sepolia is not connected, so a price cannot be fetched.");
      return;
    }
    let amount: bigint;
    try {
      amount = parseUnits(usdcInput.trim(), SEPOLIA_USDC_DECIMALS);
    } catch {
      setReverseNote("Enter a USDC amount.");
      return;
    }
    if (amount <= 0n) {
      setReverseNote("Enter a USDC amount.");
      return;
    }

    setBusy("reverse");
    setReverseNote(null);
    setReverseHash(undefined);
    setReverseEthLabel(undefined);
    try {
      const quote = await quoteBestUsdcToWeth(publicClient, amount);
      if (!quote) {
        setReverseQuote(undefined);
        setReverseNote("Uniswap returned no ETH for this swap. No swap was sent, and no price was made up.");
        return;
      }
      setReverseQuote(quote);

      const balance = await publicClient.readContract({
        address: SEPOLIA_USDC,
        abi: erc20BalanceAbi,
        functionName: "balanceOf",
        args: [holder],
      });
      if (balance < amount) {
        setReverseNote("This wallet does not have that much Sepolia USDC. No swap was sent.");
        return;
      }

      const allowance = await publicClient.readContract({
        address: SEPOLIA_USDC,
        abi: erc20BalanceAbi,
        functionName: "allowance",
        args: [holder, SEPOLIA_SWAP_ROUTER_02],
      });
      if (allowance < amount) {
        const approveHash = await writeTx(() =>
          writeWallet({
            address: SEPOLIA_USDC,
            abi: erc20BalanceAbi,
            functionName: "approve",
            args: [SEPOLIA_SWAP_ROUTER_02, amount],
            chainId: sepolia.id,
          }),
        );
        if (!approveHash) throw new Error("The wallet returned no approval hash.");
      }

      const calls = buildUsdcToEthMulticall(holder, quote);
      const before = await publicClient.getBalance({ address: holder });
      const hash = await writeTx(() =>
        writeWallet({
          address: SEPOLIA_SWAP_ROUTER_02,
          abi: swapRouterAbi,
          functionName: "multicall",
          args: [calls],
          chainId: sepolia.id,
        }),
      );
      if (!hash) throw new Error("The wallet returned no transaction hash.");
      const receipt = await publicClient.getTransactionReceipt({ hash });
      const after = await publicClient.getBalance({ address: holder });
      const gas = receipt.gasUsed * receipt.effectiveGasPrice;
      const received = after + gas > before ? after + gas - before : 0n;
      setReverseHash(hash);
      setReverseEthLabel(`${formatEther(received)} ETH`);
      await refetchSepoliaUsdc();
    } catch (error) {
      setReverseNote(policyMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const plan: TraceLine[] = [
    { label: "1. Identity", detail: `Check the name for ${agentName}.`, tone: "info" },
    { label: "2. Card", detail: "Check the cap, the expiry, and who can be paid.", tone: "info" },
    {
      label: "3. Quote",
      detail: isSepolia
        ? "Get a live Uniswap price: 0.01 ETH for USDC."
        : "There is no Uniswap pool on this chain. No price is invented.",
      tone: "info",
    },
    {
      label: "4. Propose",
      detail: canRoute
        ? `${agentName} proposes a swap of ${DEFAULT_SWAP_ETH} ETH for USDC.`
        : isSepolia
          ? `${agentName} can read the pool price. This card cannot send the swap.`
          : `${agentName} proposes a ${DEFAULT_SWAP_ETH} ETH payment to Merchant A.`,
      tone: "info",
    },
    { label: "5. Sign", detail: `Wait for ${agentName} to sign with the connected wallet.`, tone: "wait" },
    {
      label: "6. Result",
      detail: "Show the transaction hash. On Sepolia it opens on Etherscan.",
      tone: "info",
    },
  ];
  const visibleTrace = trace ?? plan;

  return (
    <section className={`${styles.ticket} ${styles.ticketFeatured}`}>
      <div className={styles.blocks}>
        <h2 className={styles.ticketTitle}>3. Agent trade</h2>
        <div className={`${styles.actor} ${styles.blocks}`} data-verified={identity.verified ? "yes" : "no"}>
          <div className={styles.actorKicker}>Agent</div>
          <div className={styles.actorName}>{agentName}</div>
          <p className={styles.actorNote}>
            {identity.verified
              ? `${kindLabel(identity.kind, identity.label)} is the name for this trade.`
              : "This wallet is not verified. The trade uses the same check as issuing a verified card."}
          </p>
          {connectedAddress ? (
            <div className={styles.row}>
              <span>Wallet</span>
              <Address address={connectedAddress} chain={targetNetwork} />
            </div>
          ) : null}
        </div>
        <p className="text-sm">
          {canRoute
            ? "Run the agent to swap 0.01 ETH for USDC on Sepolia, under this card. USDC goes to the agent wallet. The card allows Merchant A and the Uniswap router. A prepaid card allows only one payee, so it cannot add the router."
            : isSepolia
              ? "This Sepolia card can pay Merchant A. It cannot forward a swap. The price quote is live. The swap is not sent."
              : "There is no Uniswap pool on the local chain. The agent pays 0.01 ETH to Merchant A. That is a payment, not a swap."}
        </p>
        <ol className={styles.traceList}>
          {visibleTrace.map(line => (
            <li key={line.label} className={styles.trace} data-tone={line.tone}>
              <span className={styles.traceLabel}>{line.label}. </span>
              <span className="break-all">{line.detail}</span>
            </li>
          ))}
        </ol>
        <div className={styles.row}>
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
          <div className={`${styles.inset} ${styles.blocks} text-sm`}>
            <div>
              Transaction hash: <HashLink hash={settlementHash} chainId={targetNetwork.id} isLocal={isLocalNetwork} />
            </div>
            {settlementId && <div className="break-all opacity-70">Settlement id {settlementId}</div>}
            {receivedLabel && (
              <div>
                USDC received by {agentName}: {receivedLabel}
              </div>
            )}
          </div>
        )}
        {isSepolia ? (
          <div className={styles.blocks}>
            <div>
              Sepolia USDC in this wallet:{" "}
              {connectedAddress
                ? sepoliaUsdcBalance !== undefined
                  ? formatUsdc(sepoliaUsdcBalance)
                  : "Checking…"
                : "Connect a wallet."}
            </div>
            <div className={styles.row}>
              <span className="label-text">USDC</span>
              <input
                className="input input-bordered"
                inputMode="decimal"
                value={usdcInput}
                onChange={event => setUsdcInput(event.target.value)}
                aria-label="USDC amount"
              />
              <button type="button" className="btn btn-outline" disabled={busy !== null} onClick={swapUsdcBack}>
                {busy === "reverse" ? "Swapping…" : "Swap USDC back to ETH"}
              </button>
            </div>
            {reverseQuote && (
              <div>
                {formatUsdc(reverseQuote.amountIn)} for {formatEther(reverseQuote.amountOut)} ETH. At least{" "}
                {formatEther(reverseQuote.amountOutMinimum)} ETH (5% slippage).
              </div>
            )}
            {reverseHash && (
              <div className={styles.blocks}>
                <div>
                  Transaction hash: <HashLink hash={reverseHash} chainId={targetNetwork.id} isLocal={isLocalNetwork} />
                </div>
                {reverseEthLabel && <div>ETH received: {reverseEthLabel}</div>}
              </div>
            )}
            {reverseNote && <div className="whitespace-pre-wrap break-words">{reverseNote}</div>}
          </div>
        ) : (
          <p>There is no Uniswap pool on this chain. No price is invented.</p>
        )}
        <div className={styles.fine}>
          Swap router {SEPOLIA_SWAP_ROUTER_02}. Pool fee 0.3%. USDC {SEPOLIA_USDC}.
          {priorCard ? ` Earlier card ${PRIOR_SEPOLIA_CLEARANCE_CARD} can pay, but it cannot forward a swap.` : ""}
        </div>
      </div>
    </section>
  );
};

const keccak256Id = (holder: AddressType, cardId: bigint): Hex =>
  keccak256(stringToHex(`agent:${holder}:${cardId.toString()}:${Date.now()}:${crypto.randomUUID()}`));
