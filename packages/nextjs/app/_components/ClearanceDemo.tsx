"use client";

import { useCallback, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Address } from "@scaffold-ui/components";
import { type Address as AddressType, type Hex, formatEther, keccak256, parseEther, stringToHex } from "viem";
import { hardhat, sepolia } from "viem/chains";
import { useAccount, useEnsName } from "wagmi";
import { type AgentOutcome, AgentTrade } from "~~/app/_components/AgentTrade";
import styles from "~~/app/_components/product.module.css";
import {
  useScaffoldContract,
  useScaffoldReadContract,
  useScaffoldWriteContract,
  useTargetNetwork,
} from "~~/hooks/scaffold-eth";
import { useSpaceIdAgentId } from "~~/hooks/useSpaceIdAgentId";
import {
  DEMO_AGENT_LABEL,
  DEMO_ENS_LABEL,
  ENS_UNIVERSAL_RESOLVER,
  IdentityKind,
  SEPOLIA_CLEARANCE_CARD,
  SEPOLIA_SWAP_ROUTER_02,
  SPACE_ID_AGENT_NFT,
  payeesFor,
  verifiedAllowlist,
} from "~~/utils/clearance/constants";
import { formatExpiry, kindLabel, laneLabel, policyMessage } from "~~/utils/clearance/format";
import { getBlockExplorerTxLink } from "~~/utils/scaffold-eth";

type Busy =
  | null
  | "ens"
  | "agent"
  | "clear"
  | "issue"
  | "prepaid"
  | "tryVerified"
  | "pay"
  | "overCap"
  | "unlisted"
  | "confirmHeld"
  | "replay";

type PaymentLock = {
  status: "idle" | "held" | "pending" | "confirmed" | "failed";
  settlementId?: Hex;
  hash?: Hex;
  reason?: string;
};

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

const newSettlementId = (cardId: bigint, address: AddressType) =>
  keccak256(stringToHex(`clearance:${address}:${cardId}:${Date.now()}:${crypto.randomUUID()}`));

const shortHash = (hash: Hex) => `${hash.slice(0, 6)}…${hash.slice(-4)}`;

const SettlementHashLink = ({ hash, chainId, isLocal }: { hash: Hex; chainId: number; isLocal: boolean }) => {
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

export const ClearanceDemo = () => {
  const { address: connectedAddress, chain } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const isLocalNetwork = targetNetwork.id === hardhat.id;
  const isSepolia = targetNetwork.id === sepolia.id;
  const { merchant: merchantAddress, unlisted: unlistedAddress } = payeesFor(targetNetwork.id);
  const liveAgent = useSpaceIdAgentId(connectedAddress);
  const { data: rpcEnsName, isLoading: rpcEnsLoading } = useEnsName({
    address: connectedAddress,
    chainId: targetNetwork.id === sepolia.id ? sepolia.id : targetNetwork.id,
    query: { enabled: Boolean(connectedAddress) && !isLocalNetwork },
  });

  const { data: clearance } = useScaffoldContract({ contractName: "ClearanceCard" });
  const { writeContractAsync: writeVerifier } = useScaffoldWriteContract({ contractName: "MockIdentityVerifier" });
  const { writeContractAsync: writeCard } = useScaffoldWriteContract({ contractName: "ClearanceCard" });

  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "err" | "info"; text: string; step: number } | null>(null);
  const [lock, setLock] = useState<PaymentLock>({ status: "idle" });
  const [capInput, setCapInput] = useState("0.1");
  const [durationHours, setDurationHours] = useState("24");
  const [payAmount, setPayAmount] = useState("0.01");
  const [active, setActive] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [started, setStarted] = useState(false);
  const [skillCopied, setSkillCopied] = useState(false);
  const [paidSnapshot, setPaidSnapshot] = useState<{ hash: Hex; settlementId?: Hex } | null>(null);
  const [policyReason, setPolicyReason] = useState<string | null>(null);
  const [lastRefusal, setLastRefusal] = useState("No refusal yet.");
  const [identityNote, setIdentityNote] = useState<string | null>(null);
  const [retrySeen, setRetrySeen] = useState(false);
  const [agentOutcome, setAgentOutcome] = useState<AgentOutcome | null>(null);
  const onAgentOutcome = useCallback((outcome: AgentOutcome) => {
    setAgentOutcome(outcome);
  }, []);

  const { data: identityRaw, refetch: refetchIdentity } = useScaffoldReadContract({
    contractName: "ClearanceCard",
    functionName: "identityOf",
    args: [connectedAddress],
  });
  const { data: prepaidMaxCap } = useScaffoldReadContract({
    contractName: "ClearanceCard",
    functionName: "prepaidMaxCap",
  });
  const { data: prepaidMaxDuration } = useScaffoldReadContract({
    contractName: "ClearanceCard",
    functionName: "prepaidMaxDuration",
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
  const paymentLocked = lock.status === "held" || lock.status === "pending";

  const remaining = issuedCard ? issuedCard.cap - issuedCard.spent : 0n;
  const overCapAmount = issuedCard ? issuedCard.cap - issuedCard.spent + 1n : 0n;
  let payAmountWei = 0n;
  try {
    payAmountWei = parseEther(payAmount || "0");
  } catch {
    payAmountWei = 0n;
  }
  const payCovered = Boolean(issuedCard) && payAmountWei > 0n && remaining >= payAmountWei;

  const prepaidHours = prepaidMaxDuration ? Number(prepaidMaxDuration) / 3600 : 1;
  const prepaidCapEth = prepaidMaxCap ? formatEther(prepaidMaxCap) : "0.05";

  const refresh = async () => {
    await Promise.all([refetchIdentity(), refetchCardIds(), refetchCard()]);
  };

  const show = (tone: "ok" | "err" | "info", text: string) => setNotice({ tone, text, step: active });

  const run = async (key: Busy, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (error) {
      show("err", policyMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const setIdentity = (kind: number, label: string, key: Busy) =>
    run(key, async () => {
      if (!connectedAddress) throw new Error("Connect a wallet first. On the local chain, a Burner Wallet is enough.");
      await writeVerifier({ functionName: "setOwnIdentity", args: [kind, label] });
      await refresh();
      show(
        "ok",
        kind === IdentityKind.None
          ? "Name cleared. This wallet is unverified. A verified card will be refused."
          : `Name set to ${kindLabel(kind, label)}. You can issue a verified card.`,
      );
    });

  const readCheck = async (fn: "checkIssueVerified" | "checkOpenPrepaid" | "checkPay", args: unknown[]) => {
    if (!clearance)
      throw new Error("No card contract on this network. On the local chain, run yarn deploy and reload.");
    const result = (await (clearance as any).read[fn](args)) as
      { allowed: boolean; reason: string } | [boolean, string];
    if (Array.isArray(result)) return { allowed: Boolean(result[0]), reason: String(result[1] ?? "") };
    return { allowed: Boolean(result.allowed), reason: String(result.reason ?? "") };
  };

  const tryVerifiedWhileUnverified = () =>
    run("tryVerified", async () => {
      if (!connectedAddress) throw new Error("Connect a wallet first.");
      const cap = parseEther("0.1");
      const duration = BigInt(24 * 3600);
      const allowlist = verifiedAllowlist(targetNetwork.id, clearance?.address, merchantAddress);
      const check = await readCheck("checkIssueVerified", [connectedAddress, cap, duration, allowlist]);
      if (!check.allowed) {
        setIdentityNote(check.reason);
        show("err", check.reason);
        return;
      }
      show("info", "Unexpected result: this wallet would be allowed to issue a verified card.");
    });

  const issueVerified = () =>
    run("issue", async () => {
      if (!connectedAddress) throw new Error("Connect a wallet first.");
      const cap = parseEther(capInput || "0");
      const duration = BigInt(Math.round(Number(durationHours || "0") * 3600));
      const allowlist = verifiedAllowlist(targetNetwork.id, clearance?.address, merchantAddress);
      const check = await readCheck("checkIssueVerified", [connectedAddress, cap, duration, allowlist]);
      if (!check.allowed) {
        show("err", check.reason);
        return;
      }
      await writeCard({
        functionName: "issueVerifiedCard",
        args: [cap, duration, allowlist],
        value: cap,
      });
      await refresh();
      show("ok", "Verified card issued. The cap, the expiry, and the allowed payees are saved on the card.");
    });

  const openPrepaid = () =>
    run("prepaid", async () => {
      if (!connectedAddress) throw new Error("Connect a wallet first.");
      if (!prepaidMaxCap || !prepaidMaxDuration) {
        throw new Error("Prepaid limits are still loading. Try again in a moment.");
      }
      const check = await readCheck("checkOpenPrepaid", [
        connectedAddress,
        prepaidMaxCap,
        prepaidMaxDuration,
        [merchantAddress],
        prepaidMaxCap,
      ]);
      if (!check.allowed) {
        show("err", check.reason);
        return;
      }
      await writeCard({
        functionName: "openPrepaidCard",
        args: [prepaidMaxCap, prepaidMaxDuration, [merchantAddress]],
        value: prepaidMaxCap,
      });
      await refresh();
      show(
        "ok",
        `Prepaid card opened. Cap ${prepaidCapEth} ETH. Expiry ${prepaidHours} hour. One allowed payee. Funded in full.`,
      );
    });

  const requireCard = () => {
    if (!connectedAddress) throw new Error("Connect a wallet first.");
    if (cardId === undefined || !issuedCard) throw new Error("Issue a card first.");
    return { address: connectedAddress, cardId, issuedCard };
  };

  const sendPay = async (to: AddressType, amount: bigint, settlementId: Hex) => {
    const ctx = requireCard();
    if (paymentLocked && lock.settlementId && settlementId !== lock.settlementId) {
      const text = "No transaction hash yet. A second payment stays blocked so the card is not charged twice.";
      setLock(current => ({ ...current, reason: text }));
      setLastRefusal(text);
      show("err", text);
      return undefined;
    }
    const check = await readCheck("checkPay", [ctx.cardId, ctx.address, to, amount, settlementId]);
    if (!check.allowed) {
      const exhausted = check.reason === "Payment would exceed the card's spending cap";
      show(
        "err",
        exhausted
          ? `${check.reason}. This payment was not sent. Continue stays off until a payment has a transaction hash. Issue a new card, then pay again.`
          : check.reason,
      );
      return undefined;
    }
    setLock({ status: "pending", settlementId, reason: undefined });
    const hash = await writeCard({ functionName: "pay", args: [ctx.cardId, to, amount, settlementId] });
    await refresh();
    if (hash) {
      setLock({ status: "confirmed", settlementId, hash });
      show("ok", `Payment sent. Transaction hash ${hash}`);
      return hash;
    }
    setLock({
      status: "failed",
      settlementId,
      reason: "The transaction was sent, but the wallet did not return a hash.",
    });
    return undefined;
  };

  const cleanPay = () =>
    run("pay", async () => {
      const ctx = requireCard();
      const amount = parseEther(payAmount || "0");
      const settlementId = newSettlementId(ctx.cardId, ctx.address);
      const hash = await sendPay(merchantAddress, amount, settlementId);
      if (hash) setPaidSnapshot(current => current ?? { hash, settlementId });
    });

  const refuseOverCap = () =>
    run("overCap", async () => {
      const ctx = requireCard();
      if (overCapAmount === 0n) throw new Error("This card has no cap left to exceed. Issue a new card.");
      const settlementId = newSettlementId(ctx.cardId, ctx.address);
      const check = await readCheck("checkPay", [
        ctx.cardId,
        ctx.address,
        merchantAddress,
        overCapAmount,
        settlementId,
      ]);
      const reason = check.reason || "Payment would exceed the card's spending cap";
      setPolicyReason(reason);
      if (!check.allowed) setLastRefusal(reason);
      show("err", reason);
      if (check.allowed) {
        await writeCard({ functionName: "pay", args: [ctx.cardId, merchantAddress, overCapAmount, settlementId] });
      }
    });

  const refuseUnlisted = () =>
    run("unlisted", async () => {
      const ctx = requireCard();
      const amount = parseEther("0.001");
      const settlementId = newSettlementId(ctx.cardId, ctx.address);
      const check = await readCheck("checkPay", [ctx.cardId, ctx.address, unlistedAddress, amount, settlementId]);
      const reason = check.reason || "This address is not on the card's payee list";
      setPolicyReason(reason);
      if (!check.allowed) setLastRefusal(reason);
      show("err", reason);
      if (check.allowed) {
        await writeCard({ functionName: "pay", args: [ctx.cardId, unlistedAddress, amount, settlementId] });
      }
    });

  const holdPayment = () => {
    setRetrySeen(true);
    try {
      const ctx = requireCard();
      if (paymentLocked) {
        const text = "No transaction hash yet. A second payment stays blocked so the card is not charged twice.";
        setLock(current => ({ ...current, reason: text }));
        setLastRefusal(text);
        show("err", text);
        return;
      }
      const settlementId = newSettlementId(ctx.cardId, ctx.address);
      const text = "This payment is held. It has no transaction hash yet. Retry stays refused until you submit it.";
      setLock({ status: "held", settlementId, reason: text });
      show("info", text);
    } catch (error) {
      show("err", policyMessage(error));
    }
  };

  const retryWithoutHash = () => {
    setRetrySeen(true);
    if (lock.status === "held" || lock.status === "pending" || !lock.hash) {
      const text = "No transaction hash yet. A second payment stays blocked so the card is not charged twice.";
      setLock(current => ({ ...current, reason: text }));
      setLastRefusal(text);
      show("err", text);
      return;
    }
    show(
      "info",
      "This payment already has a transaction hash. Choose “Replay the same settlement id” to see the card refuse it.",
    );
  };

  const confirmHeld = () =>
    run("confirmHeld", async () => {
      requireCard();
      if (lock.status !== "held" || !lock.settlementId) {
        throw new Error("Hold a payment first. Submit needs a payment that is still waiting for a hash.");
      }
      const amount = parseEther(payAmount || "0");
      await sendPay(merchantAddress, amount, lock.settlementId);
    });

  const replaySettlement = () =>
    run("replay", async () => {
      setRetrySeen(true);
      const ctx = requireCard();
      if (!lock.settlementId || !lock.hash) {
        throw new Error("Submit the payment first. Replay needs a transaction hash.");
      }
      const amount = parseEther(payAmount || "0");
      const check = await readCheck("checkPay", [ctx.cardId, ctx.address, merchantAddress, amount, lock.settlementId]);
      const reason = check.reason || "This payment was already used. The card will not charge it again.";
      if (!check.allowed) {
        setLock(current => ({ ...current, reason }));
        setLastRefusal(reason);
      }
      show("err", reason);
      if (check.allowed) {
        await writeCard({
          functionName: "pay",
          args: [ctx.cardId, merchantAddress, amount, lock.settlementId],
        });
      }
    });

  const identityResult = identity.verified
    ? `Verified as ${identity.label || kindLabel(identity.kind, identity.label)}`
    : issuedCard
      ? "Prepaid card"
      : (identityNote ?? "");
  const stepDone = [
    Boolean(identityResult),
    Boolean(issuedCard),
    Boolean(agentOutcome?.hash || agentOutcome?.summary),
    Boolean(paidSnapshot),
    Boolean(policyReason),
    retrySeen,
  ];
  const rail = [
    { title: "Identity", result: identityResult },
    { title: "Issue a card", result: issuedCard && cardId !== undefined ? `Card #${cardId.toString()}` : "" },
    {
      title: "Agent trade",
      result: agentOutcome?.hash ? shortHash(agentOutcome.hash) : (agentOutcome?.summary ?? ""),
    },
    { title: "Payment", result: paidSnapshot ? shortHash(paidSnapshot.hash) : "" },
    { title: "Refusals", result: policyReason ?? "" },
    { title: "Retry", result: retrySeen ? lock.reason || "No transaction hash yet" : "" },
  ];
  const goNext = () => {
    if (!stepDone[active]) return;
    const next = Math.min(active + 1, rail.length - 1);
    setActive(next);
    setFurthest(reached => Math.max(reached, next));
    window.scrollTo(0, 0);
  };
  const goBack = () => {
    if (active === 0) {
      setStarted(false);
      window.scrollTo(0, 0);
      return;
    }
    setActive(current => Math.max(0, current - 1));
    window.scrollTo(0, 0);
  };

  if (!started) {
    return (
      <div className={`${styles.sheet} ${styles.cover} product-demo product-root grow`}>
        <div className={styles.coverStage}>
          <div className={`${styles.coverCopy} ${styles.blocks}`}>
            <div className={`${styles.masthead} ${styles.blocks}`}>
              <p className={styles.kicker}>Payment permission for one agent job</p>
              <h1 className={styles.title}>Clearance Card</h1>
              <p className={styles.lede}>
                Clearance Card gives one job an agent does for you a payment permission that both sides can check. You
                give your agent the job and a budget. The agent finds the seller, gets a quote, and pays through this
                card. The card pays only if the amount is within the cap, the payee is allowed, and this settlement has
                not been paid before.
              </p>
            </div>
            <div className={`${styles.inset} ${styles.blocks} text-sm`}>
              <div className="break-all">
                Contract on Ethereum Sepolia:{" "}
                <a className="link" href={`https://sepolia.etherscan.io/address/${SEPOLIA_CLEARANCE_CARD}`}>
                  {SEPOLIA_CLEARANCE_CARD}
                </a>
              </div>
              <div className={styles.blocks}>
                <div>Skill for your agent</div>
                <div className={styles.row}>
                  <pre className="m-0 min-w-0 flex-1 overflow-x-auto">
                    <code>npx skills add https://clearance-card.laubolin0816.workers.dev</code>
                  </pre>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      void navigator.clipboard
                        .writeText("npx skills add https://clearance-card.laubolin0816.workers.dev")
                        .then(() => {
                          setSkillCopied(true);
                          window.setTimeout(() => setSkillCopied(false), 2000);
                        });
                    }}
                  >
                    {skillCopied ? "Copied" : "Copy"}
                  </button>
                </div>
                <p className={styles.muted}>
                  Paste this into Claude Code, Codex, Cursor, or another agent that can run a command. It installs the
                  skill. It does not connect a wallet.
                </p>
              </div>
              <div className={styles.blocks}>
                <div>Example</div>
                <button
                  type="button"
                  className="btn btn-primary w-fit"
                  onClick={() => {
                    setStarted(true);
                    window.scrollTo(0, 0);
                  }}
                >
                  See the six-step example
                </button>
              </div>
            </div>
          </div>
          <Image
            src="/clearance-card-card.svg"
            alt=""
            width={760}
            height={480}
            unoptimized
            className={styles.coverCard}
          />
        </div>
      </div>
    );
  }

  return (
    <div className={`${styles.sheet} ${styles.flow} ${styles.blocks} product-demo product-root grow`}>
      {!connectedAddress ? (
        <div className="alert alert-info">
          <span>
            Connect a wallet to start. For the Sepolia demo, switch the wallet to <strong>Ethereum Sepolia</strong> and
            connect the account whose primary name is <code>bolin.eth</code>. On the local Anvil chain, use Connect
            Wallet → Burner Wallet, then the faucet if the account needs ETH.
          </span>
        </div>
      ) : (
        <div className={`${styles.inset} ${styles.row} text-sm`}>
          <span className={styles.muted}>Connected</span>
          <Address address={connectedAddress} chain={targetNetwork} />
          <span className={`badge ${identity.verified ? "badge-success" : "badge-warning"}`}>
            {identity.verified ? kindLabel(identity.kind, identity.label) : "Unverified"}
          </span>
        </div>
      )}

      {connectedAddress && !isLocalNetwork && chain && chain.id !== sepolia.id && (
        <div className="alert alert-warning">
          <span>
            This wallet is not on Ethereum Sepolia. Switch to Ethereum Sepolia in the wallet to use the deployed card.
          </span>
        </div>
      )}

      {isSepolia && (
        <p className={styles.fine}>
          Sepolia card <code className="break-all">{SEPOLIA_CLEARANCE_CARD}</code>. Merchant A{" "}
          <code className="break-all">{merchantAddress}</code>. A verified card is funded when it is issued (demo
          default 0.1 ETH, plus a little gas). A normal payment is 0.01 ETH to Merchant A.
        </p>
      )}

      <ol className={styles.rail}>
        {rail.map((step, index) => (
          <li key={step.title}>
            <button
              type="button"
              className={styles.railItem}
              data-current={index === active ? "yes" : "no"}
              data-done={stepDone[index] ? "yes" : "no"}
              disabled={index > furthest}
              title={step.result || step.title}
              onClick={() => {
                if (index <= furthest) setActive(index);
              }}
            >
              <span className={styles.railTitle}>{step.title}</span>
              {index <= furthest && step.result ? <span className={styles.railResult}>{step.result}</span> : null}
            </button>
          </li>
        ))}
      </ol>

      <div className={`${styles.inset} ${styles.blocks} text-sm`}>
        {issuedCard ? (
          <>
            <div>Remaining cap: {formatEther(remaining)} ETH</div>
            <div>Expiry: {formatExpiry(issuedCard.expiry)}</div>
            <div className={styles.addressStack}>
              <div>Allowed payees:</div>
              {issuedCard.allowlist.map(payee => (
                <Address key={payee} address={payee} chain={targetNetwork} />
              ))}
            </div>
            <div className="whitespace-pre-wrap break-words">Last refusal reason: {lastRefusal}</div>
          </>
        ) : (
          <div>No card issued yet.</div>
        )}
      </div>

      {notice && notice.step === active && (
        <div
          className={`alert w-full ${notice.tone === "ok" ? "alert-success" : notice.tone === "err" ? "alert-error" : "alert-info"}`}
        >
          <span className="whitespace-pre-wrap break-words">{notice.text}</span>
        </div>
      )}

      <div className={styles.stack}>
        <section className={styles.ticket} hidden={active !== 0}>
          <div className={styles.blocks}>
            <h2 className={styles.ticketTitle}>1. Identity</h2>
            <p>
              This wallet starts unverified. On Sepolia, a primary ENS name can unlock a verified card. The{" "}
              <code>.ai</code> handle from BNB Chain is a live read only. That read does not by itself unlock a Sepolia
              verified card.
            </p>
            {isLocalNetwork && (
              <p className="text-sm opacity-80">
                On the local chain, present a sample ENS name or a <code>.ai</code> Agent ID so the next steps can run.
              </p>
            )}
            {connectedAddress && (
              <div className={`${styles.inset} ${styles.blocks} text-sm`}>
                <div>
                  <strong>BNB Chain Agent ID</strong> <code className="break-all">{SPACE_ID_AGENT_NFT}</code>. This is a
                  live read in the browser. It is not a bridge.
                </div>
                {liveAgent.loading ? (
                  <div>Checking BNB Chain…</div>
                ) : liveAgent.error ? (
                  <div className="text-error">Could not read the BNB Chain Agent ID: {liveAgent.error}</div>
                ) : liveAgent.handle ? (
                  <div>
                    Handle on this address: <strong>{liveAgent.handle}</strong>. This read does not unlock a Sepolia
                    verified card.
                  </div>
                ) : (
                  <div>This address has no .ai Agent ID on BNB Chain.</div>
                )}
                {!isLocalNetwork && (
                  <div>
                    <strong>ENS lookup on the connected network:</strong>{" "}
                    {rpcEnsLoading ? "Looking up…" : rpcEnsName ? String(rpcEnsName) : "No primary name returned."} The
                    card checks the name on Sepolia. This lookup alone does not issue the card. Resolver{" "}
                    <code className="break-all">{ENS_UNIVERSAL_RESOLVER}</code>.
                  </div>
                )}
                <div>
                  <strong>Name on this card:</strong>{" "}
                  {identity.verified ? kindLabel(identity.kind, identity.label) : "Unverified"}
                </div>
              </div>
            )}
            {isLocalNetwork && (
              <div className={styles.row}>
                <button
                  className="btn btn-sm btn-outline"
                  disabled={busy !== null}
                  onClick={() => setIdentity(IdentityKind.None, "", "clear")}
                >
                  {busy === "clear" ? "Clearing…" : "Remain unverified"}
                </button>
                <button
                  className="btn btn-sm btn-primary"
                  disabled={busy !== null}
                  onClick={() => setIdentity(IdentityKind.Ens, DEMO_ENS_LABEL, "ens")}
                >
                  {busy === "ens" ? "Presenting…" : `Present ENS (${DEMO_ENS_LABEL})`}
                </button>
                <button
                  className="btn btn-sm btn-outline"
                  disabled={busy !== null}
                  onClick={() => setIdentity(IdentityKind.AgentId, DEMO_AGENT_LABEL, "agent")}
                >
                  {busy === "agent" ? "Presenting…" : `Present .ai Agent ID (${DEMO_AGENT_LABEL})`}
                </button>
                <button
                  className="btn btn-sm btn-outline btn-error"
                  disabled={busy !== null}
                  onClick={tryVerifiedWhileUnverified}
                >
                  {busy === "tryVerified" ? "Checking…" : "Try a verified card while unverified"}
                </button>
              </div>
            )}
            <p className="text-sm opacity-80">
              If you skip a verified name, you can open a prepaid card. The cap is at most {prepaidCapEth} ETH. The
              expiry is at most {prepaidHours} hour. Only one payee is allowed. The cap must be funded up front.
            </p>
            <button className="btn btn-sm btn-outline w-fit" disabled={busy !== null} onClick={openPrepaid}>
              {busy === "prepaid" ? "Opening…" : "Open a stricter prepaid card"}
            </button>
            {!isLocalNetwork && (
              <p className="text-sm opacity-80">
                On Sepolia, register a primary ENS name at{" "}
                <a className="link" href="https://sepolia.app.ens.domains/" target="_blank" rel="noreferrer">
                  sepolia.app.ens.domains
                </a>
                , then set it as this wallet&apos;s primary name. You need Sepolia ETH for gas, and MockUSDC for the
                fee. A <code>.ai</code> Agent ID on Sepolia needs a separate issuer record. The BNB Chain handle above
                is only a live read.
              </p>
            )}
          </div>
        </section>

        <section className={styles.ticket} hidden={active !== 1}>
          <div className={styles.blocks}>
            <h2 className={styles.ticketTitle}>2. Issue a card</h2>
            <p>Issue a verified card. Fund the spending cap. Choose who can be paid.</p>
            <div className={styles.fieldGrid}>
              <label className={styles.field}>
                <span className="label-text">Cap (ETH)</span>
                <input className="input input-bordered" value={capInput} onChange={e => setCapInput(e.target.value)} />
              </label>
              <label className={styles.field}>
                <span className="label-text">Duration (hours)</span>
                <input
                  className="input input-bordered"
                  value={durationHours}
                  onChange={e => setDurationHours(e.target.value)}
                />
              </label>
            </div>
            <div className={`${styles.blocks} text-sm`}>
              <div className={styles.row}>
                <span>Allowed payee (Merchant A):</span>
                <Address address={merchantAddress} chain={targetNetwork} />
              </div>
              {verifiedAllowlist(targetNetwork.id, clearance?.address, merchantAddress).length > 1 && (
                <div className={styles.row}>
                  <span>Also allowed for the swap (Uniswap router):</span>
                  <Address address={SEPOLIA_SWAP_ROUTER_02} chain={targetNetwork} />
                </div>
              )}
            </div>
            <button className="btn btn-primary w-fit" disabled={busy !== null} onClick={issueVerified}>
              {busy === "issue" ? "Issuing…" : "Issue verified card and fund the cap"}
            </button>
            {issuedCard && cardId !== undefined && (
              <div className={`${styles.inset} ${styles.blocks} text-sm`}>
                <div>
                  <strong>Card #{cardId.toString()}</strong> · {laneLabel(issuedCard.lane)} ·{" "}
                  {issuedCard.identityLabel || "no identity label"}
                </div>
                <div>
                  Cap {formatEther(issuedCard.cap)} ETH · spent {formatEther(issuedCard.spent)} ETH · remaining{" "}
                  {formatEther(remaining)} ETH
                </div>
                <div>
                  Balance {formatEther(issuedCard.balance)} ETH · expires {formatExpiry(issuedCard.expiry)}
                </div>
              </div>
            )}
          </div>
        </section>

        <div hidden={active !== 2}>
          <AgentTrade merchantAddress={merchantAddress} onOutcome={onAgentOutcome} />
        </div>

        <section className={styles.ticket} hidden={active !== 3}>
          <div className={styles.blocks}>
            <h2 className={styles.ticketTitle}>4. Payment</h2>
            <p>
              Pay 0.01 ETH to Merchant A. The payment must stay inside the cap and on the allowed list. The transaction
              hash appears below. On Sepolia it opens on Etherscan. On the local chain it opens in the local explorer.
            </p>
            {issuedCard && (
              <p className={styles.fine}>
                {formatEther(remaining)} ETH left of the {formatEther(issuedCard.cap)} ETH cap.
                {!payCovered &&
                  " This card cannot cover the payment. Continue stays off until a new card's payment has a transaction hash."}
              </p>
            )}
            <div className={styles.row}>
              <span className="label-text">Amount (ETH)</span>
              <input className="input input-bordered" value={payAmount} onChange={e => setPayAmount(e.target.value)} />
              <button className="btn btn-primary w-fit" disabled={busy !== null || paymentLocked} onClick={cleanPay}>
                {busy === "pay" ? "Paying…" : "Pay Merchant A"}
              </button>
            </div>
            {issuedCard && !payCovered && (
              <button
                type="button"
                className="btn btn-outline w-fit"
                onClick={() => {
                  setActive(1);
                  window.scrollTo(0, 0);
                }}
              >
                Back to issue a new card
              </button>
            )}
            {paidSnapshot && (
              <div className={`${styles.inset} ${styles.blocks} text-sm`}>
                <div>
                  Transaction hash:{" "}
                  <SettlementHashLink hash={paidSnapshot.hash} chainId={targetNetwork.id} isLocal={isLocalNetwork} />
                </div>
                {paidSnapshot.settlementId && (
                  <div className="break-all opacity-70">Settlement id {paidSnapshot.settlementId}</div>
                )}
              </div>
            )}
          </div>
        </section>

        <section className={styles.ticket} hidden={active !== 4}>
          <div className={styles.blocks}>
            <h2 className={styles.ticketTitle}>5. Refusals</h2>
            <p>
              Try a payment over the cap, or to an address that is not on the list. The refusal stays on this page, with
              the reason. If the card refuses, no payment is sent.
            </p>
            <div className={styles.row}>
              <button
                className="btn btn-outline btn-error"
                disabled={busy !== null || paymentLocked}
                onClick={refuseOverCap}
              >
                {busy === "overCap"
                  ? "Checking…"
                  : `Pay over cap (${issuedCard ? formatEther(overCapAmount) : "—"} ETH)`}
              </button>
              <button
                className="btn btn-outline btn-error"
                disabled={busy !== null || paymentLocked}
                onClick={refuseUnlisted}
              >
                {busy === "unlisted" ? "Checking…" : "Pay an unlisted address"}
              </button>
            </div>
            <div className={`${styles.row} text-sm opacity-70`}>
              <span>Address used here. It is not Merchant A:</span>
              <Address address={unlistedAddress} chain={targetNetwork} />
            </div>
          </div>
        </section>

        <section className={styles.ticket} hidden={active !== 5}>
          <div className={styles.blocks}>
            <h2 className={styles.ticketTitle}>6. Retry</h2>
            <p>
              A payment cannot be retried until it has a transaction hash. Replaying the same payment after it has a
              hash is refused by the card.
            </p>
            <p className="text-sm opacity-80">
              On the local chain, hold a payment here before you submit it. On Sepolia, wait until the transaction
              confirms. The hash then opens in the explorer.
            </p>
            <div className={styles.row}>
              <button className="btn btn-outline" disabled={busy !== null} onClick={holdPayment}>
                Hold a payment (no hash yet)
              </button>
              <button className="btn btn-outline btn-error" disabled={busy !== null} onClick={retryWithoutHash}>
                Retry now
              </button>
              <button
                className="btn btn-primary"
                disabled={busy !== null || lock.status !== "held"}
                onClick={confirmHeld}
              >
                {busy === "confirmHeld" ? "Submitting…" : "Submit the held payment"}
              </button>
              <button
                className="btn btn-outline"
                disabled={busy !== null || !lock.hash || !lock.settlementId}
                onClick={replaySettlement}
              >
                {busy === "replay" ? "Replaying…" : "Replay the same settlement id"}
              </button>
            </div>
            {(lock.settlementId || lock.reason) && (
              <div className={`${styles.inset} ${styles.blocks} text-sm`}>
                <div>Status: {lock.status}</div>
                {lock.settlementId && <div className="break-all">Settlement id {lock.settlementId}</div>}
                {lock.hash ? (
                  <div>
                    Transaction hash:{" "}
                    <SettlementHashLink hash={lock.hash} chainId={targetNetwork.id} isLocal={isLocalNetwork} />
                  </div>
                ) : (
                  <div>No transaction hash yet.</div>
                )}
                {lock.reason && <div className="text-error">{lock.reason}</div>}
              </div>
            )}
          </div>
        </section>
      </div>

      <div className={styles.nav}>
        <button type="button" className="btn btn-outline" onClick={goBack}>
          Back
        </button>
        {active < rail.length - 1 ? (
          <button type="button" className="btn btn-primary" disabled={!stepDone[active]} onClick={goNext}>
            Continue
          </button>
        ) : (
          <span />
        )}
      </div>
    </div>
  );
};
