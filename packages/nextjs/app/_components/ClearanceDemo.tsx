"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Address } from "@scaffold-ui/components";
import { type Address as AddressType, type Hex, formatEther, keccak256, parseEther, stringToHex } from "viem";
import { hardhat, sepolia } from "viem/chains";
import { useAccount, useEnsName } from "wagmi";
import { AgentTrade } from "~~/app/_components/AgentTrade";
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
  const [notice, setNotice] = useState<{ tone: "ok" | "err" | "info"; text: string } | null>(null);
  const [lock, setLock] = useState<PaymentLock>({ status: "idle" });
  const [capInput, setCapInput] = useState("0.1");
  const [durationHours, setDurationHours] = useState("24");
  const [payAmount, setPayAmount] = useState("0.01");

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

  const prepaidHours = prepaidMaxDuration ? Number(prepaidMaxDuration) / 3600 : 1;
  const prepaidCapEth = prepaidMaxCap ? formatEther(prepaidMaxCap) : "0.05";

  const steps = useMemo(() => {
    const issued = Boolean(issuedCard?.issued);
    const paid = lock.status === "confirmed" && Boolean(lock.hash);
    const refused = notice?.tone === "err" && (notice.text.includes("exceed") || notice.text.includes("allowlist"));
    return [
      {
        id: 1,
        title: "Identity gate",
        detail: identity.verified
          ? `Accepted: ${kindLabel(identity.kind, identity.label)}`
          : "Unverified requests are rejected from the verified lane (stricter prepaid remains open).",
        state: identity.verified ? "done" : "ready",
      },
      {
        id: 2,
        title: "Issue a card",
        detail: issued
          ? `Card #${cardId?.toString()} issued — cap ${formatEther(issuedCard!.cap)} ETH, ${laneLabel(issuedCard!.lane)}, until ${formatExpiry(issuedCard!.expiry)}`
          : "Present an identity, then issue a card with a cap, term, and allowlist.",
        state: issued ? "done" : identity.verified ? "ready" : "wait",
      },
      {
        id: 3,
        title: "Clean payment",
        detail: paid
          ? `Settled. Hash ${lock.hash}`
          : issued
            ? "Pay an allowlisted merchant within the remaining cap."
            : "Issue a card first.",
        state: paid ? "done" : issued ? "ready" : "wait",
      },
      {
        id: 4,
        title: "Policy refusals",
        detail: refused ? notice!.text : "Over-cap and unlisted payees are rejected with a visible reason.",
        state: refused ? "done" : issued ? "ready" : "wait",
      },
      {
        id: 5,
        title: "No hash, no retry",
        detail:
          lock.status === "held" || lock.status === "pending"
            ? "Blocked: no settlement hash yet, so a second payment cannot be submitted."
            : paid
              ? "A replay of the same settlement id is rejected onchain."
              : "A payment that is not yet confirmed cannot be retried.",
        state: paymentLocked ? "blocked" : paid ? "ready" : "wait",
      },
    ];
  }, [identity, issuedCard, cardId, lock, notice, paymentLocked]);

  const refresh = async () => {
    await Promise.all([refetchIdentity(), refetchCardIds(), refetchCard()]);
  };

  const show = (tone: "ok" | "err" | "info", text: string) => setNotice({ tone, text });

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
      if (!connectedAddress) throw new Error("Connect a wallet first (Burner Wallet is fine on Anvil).");
      await writeVerifier({ functionName: "setOwnIdentity", args: [kind, label] });
      await refresh();
      show(
        "ok",
        kind === IdentityKind.None
          ? "Identity cleared. This account is unverified; verified-lane issuance will be rejected."
          : `Presented ${kindLabel(kind, label)}. You can now issue a verified card.`,
      );
    });

  const readCheck = async (fn: "checkIssueVerified" | "checkOpenPrepaid" | "checkPay", args: unknown[]) => {
    if (!clearance) throw new Error("ClearanceCard is not deployed. Did you run yarn deploy?");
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
        show("err", check.reason);
        return;
      }
      show("info", "Unexpected: the contract would allow a verified card for this account.");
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
      show("ok", "Verified card issued. Cap, term, and allowlist are now enforced onchain.");
    });

  const openPrepaid = () =>
    run("prepaid", async () => {
      if (!connectedAddress) throw new Error("Connect a wallet first.");
      if (!prepaidMaxCap || !prepaidMaxDuration) throw new Error("Prepaid limits have not loaded yet.");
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
        `Stricter prepaid card opened: cap ${prepaidCapEth} ETH, term ${prepaidHours} hour, single allowlisted payee, fully funded.`,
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
      const text = "No settlement hash yet — a second payment is blocked to prevent a double charge.";
      setLock(current => ({ ...current, reason: text }));
      show("err", text);
      return undefined;
    }
    const check = await readCheck("checkPay", [ctx.cardId, ctx.address, to, amount, settlementId]);
    if (!check.allowed) {
      show("err", check.reason);
      return undefined;
    }
    setLock({ status: "pending", settlementId, reason: undefined });
    const hash = await writeCard({ functionName: "pay", args: [ctx.cardId, to, amount, settlementId] });
    await refresh();
    if (hash) {
      setLock({ status: "confirmed", settlementId, hash });
      show("ok", `Payment settled. Settlement hash ${hash}`);
      return hash;
    }
    setLock({ status: "failed", settlementId, reason: "The transaction was submitted but no hash was returned." });
    return undefined;
  };

  const cleanPay = () =>
    run("pay", async () => {
      const ctx = requireCard();
      const amount = parseEther(payAmount || "0");
      const settlementId = newSettlementId(ctx.cardId, ctx.address);
      await sendPay(merchantAddress, amount, settlementId);
    });

  const refuseOverCap = () =>
    run("overCap", async () => {
      const ctx = requireCard();
      if (overCapAmount === 0n) throw new Error("The card has no cap to overflow; issue a fresh card.");
      const settlementId = newSettlementId(ctx.cardId, ctx.address);
      const check = await readCheck("checkPay", [
        ctx.cardId,
        ctx.address,
        merchantAddress,
        overCapAmount,
        settlementId,
      ]);
      show("err", check.reason || "Payment would exceed the card's spending cap");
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
      show("err", check.reason || "Payee is not on this card's allowlist");
      if (check.allowed) {
        await writeCard({ functionName: "pay", args: [ctx.cardId, unlistedAddress, amount, settlementId] });
      }
    });

  const holdPayment = () => {
    try {
      const ctx = requireCard();
      if (paymentLocked) {
        const text = "No settlement hash yet — a second payment is blocked to prevent a double charge.";
        setLock(current => ({ ...current, reason: text }));
        show("err", text);
        return;
      }
      const settlementId = newSettlementId(ctx.cardId, ctx.address);
      const text =
        "Payment is held with a settlement id but no settlement hash yet. Retry is blocked until this payment confirms.";
      setLock({ status: "held", settlementId, reason: text });
      show("info", text);
    } catch (error) {
      show("err", policyMessage(error));
    }
  };

  const retryWithoutHash = () => {
    if (lock.status === "held" || lock.status === "pending" || !lock.hash) {
      const text = "No settlement hash yet — a second payment is blocked to prevent a double charge.";
      setLock(current => ({ ...current, reason: text }));
      show("err", text);
      return;
    }
    show("info", "There is already a settlement hash. Use “Replay the same settlement id” to see the onchain refusal.");
  };

  const confirmHeld = () =>
    run("confirmHeld", async () => {
      requireCard();
      if (lock.status !== "held" || !lock.settlementId) {
        throw new Error("Hold a payment first so there is a settlement id waiting for a hash.");
      }
      const amount = parseEther(payAmount || "0");
      await sendPay(merchantAddress, amount, lock.settlementId);
    });

  const replaySettlement = () =>
    run("replay", async () => {
      const ctx = requireCard();
      if (!lock.settlementId || !lock.hash) {
        throw new Error("Confirm a payment first so there is a settlement hash to replay.");
      }
      const amount = parseEther(payAmount || "0");
      const check = await readCheck("checkPay", [ctx.cardId, ctx.address, merchantAddress, amount, lock.settlementId]);
      show("err", check.reason || "This settlement id was already used; refusing a duplicate debit");
      if (check.allowed) {
        await writeCard({
          functionName: "pay",
          args: [ctx.cardId, merchantAddress, amount, lock.settlementId],
        });
      }
    });

  const stepClass = (state: string) => {
    if (state === "done") return "step step-primary";
    if (state === "blocked") return "step step-warning";
    if (state === "ready") return "step step-neutral";
    return "step";
  };

  return (
    <div className="flex flex-col items-center grow px-4 pt-8 pb-24 max-w-5xl mx-auto w-full">
      <div className="text-center mb-8">
        <p className="text-sm uppercase tracking-wide opacity-70 mb-1">ETHGlobal Agentic Markets</p>
        <h1 className="text-4xl font-bold">Clearance Card</h1>
        <p className="mt-3 max-w-2xl mx-auto opacity-80">
          An identity-gated settlement card. Unverified requests are refused or limited to a stricter prepaid lane. A
          registered ENS name or <code>.ai</code> Agent ID unlocks a card with a cap, a term, and an allowlist. A
          verified agent can settle a payment or, on Sepolia, swap through Uniswap under that card. Payments expose a
          clickable settlement hash; over-cap, unlisted, and unconfirmed retries are rejected with the reason on this
          page.
        </p>
      </div>

      {!connectedAddress ? (
        <div className="alert alert-info mb-6">
          <span>
            Connect a wallet to start. For the Sepolia demo, switch the wallet to <strong>Ethereum Sepolia</strong> and
            connect the account that already has primary name <code>bolin.eth</code>. On the local Anvil chain, use
            Connect Wallet → Burner Wallet, then the faucet if needed.
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-3 mb-6 text-sm">
          <span className="opacity-70">Connected</span>
          <Address address={connectedAddress} chain={targetNetwork} />
          <span className={`badge ${identity.verified ? "badge-success" : "badge-warning"}`}>
            {identity.verified ? kindLabel(identity.kind, identity.label) : "Unverified"}
          </span>
          <span className="badge badge-outline">{targetNetwork.name}</span>
        </div>
      )}

      {connectedAddress && !isLocalNetwork && chain && chain.id !== sepolia.id && (
        <div className="alert alert-warning mb-6">
          <span>
            This wallet is not on Ethereum Sepolia. Switch the network in your wallet (or the RainbowKit network picker)
            to talk to the deployed Clearance Card.
          </span>
        </div>
      )}

      {isSepolia && (
        <div className="alert alert-info mb-6 text-sm">
          <span>
            Sepolia Clearance Card <code className="break-all">{SEPOLIA_CLEARANCE_CARD}</code>. Merchant A is the
            project deployer <code className="break-all">{merchantAddress}</code>. A verified card funds its cap up
            front (demo default 0.1 ETH, plus a little gas). A clean payment default is 0.01 ETH to Merchant A.
          </span>
        </div>
      )}

      <ul className="steps steps-vertical lg:steps-horizontal w-full mb-8">
        {steps.map(step => (
          <li key={step.id} className={stepClass(step.state)}>
            <div className="text-left max-w-xs">
              <div className="font-semibold">{step.title}</div>
              <div className="text-xs opacity-70 normal-case font-normal break-all">{step.detail}</div>
            </div>
          </li>
        ))}
      </ul>

      {notice && (
        <div
          className={`alert mb-6 w-full ${notice.tone === "ok" ? "alert-success" : notice.tone === "err" ? "alert-error" : "alert-info"}`}
        >
          <span className="whitespace-pre-wrap break-words">{notice.text}</span>
        </div>
      )}

      <div className="grid gap-6 w-full">
        <section className="card bg-base-100 border border-base-300 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">1. Identity gate</h2>
            <p>
              Accounts start unverified (fail closed). On Anvil, a mock verifier lets you present an ENS name or a{" "}
              <code>.ai</code> Agent ID so the five-step walkthrough stays self-contained. On Sepolia, the card contract
              reads ENS through the official Universal Resolver{" "}
              <code className="break-all">{ENS_UNIVERSAL_RESOLVER}</code> (reverse record plus a matching forward
              resolution — the same upgradeable proxy the official ENS App uses). It cannot <code>eth_call</code> BNB
              Chain.
            </p>
            {connectedAddress && (
              <div className="bg-base-200 rounded-lg p-4 text-sm space-y-2">
                <div>
                  <strong>BNB Chain live read</strong> (SPACE ID Agent ID{" "}
                  <code className="break-all">{SPACE_ID_AGENT_NFT}</code>). This is a browser <code>eth_call</code> to
                  BNB Chain, not a Sepolia contract read and not a bridge.
                </div>
                {liveAgent.loading ? (
                  <div>Checking BNB Chain…</div>
                ) : liveAgent.error ? (
                  <div className="text-error">Could not read SPACE ID: {liveAgent.error}</div>
                ) : liveAgent.handle ? (
                  <div>
                    Handle on this address: <strong>{liveAgent.handle}</strong>. The Sepolia card will not see this
                    unless the issuer writes an Agent ID attestation.
                  </div>
                ) : (
                  <div>No SPACE ID Agent ID on this connected address.</div>
                )}
                {!isLocalNetwork && (
                  <div>
                    <strong>RPC / Universal Resolver ENS</strong> (informational, may use the connected chain&apos;s
                    RPC):{" "}
                    {rpcEnsLoading ? "Looking up…" : rpcEnsName ? String(rpcEnsName) : "No primary name returned."}{" "}
                    Issuance uses the onchain Universal Resolver verifier, not this RPC lookup alone.
                  </div>
                )}
                <div>
                  <strong>Card verifier (this chain)</strong>:{" "}
                  {identity.verified ? kindLabel(identity.kind, identity.label) : "Unverified"}
                </div>
              </div>
            )}
            {isLocalNetwork && (
              <div className="flex flex-wrap gap-2">
                <button
                  className="btn btn-sm"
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
                  className="btn btn-sm btn-primary"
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
            {!isLocalNetwork && (
              <p className="text-sm opacity-80">
                Mock identity buttons are hidden on Sepolia. Register a primary ENS name at{" "}
                <a className="link" href="https://sepolia.app.ens.domains/" target="_blank" rel="noreferrer">
                  sepolia.app.ens.domains
                </a>{" "}
                (needs Sepolia ETH for gas and MockUSDC for the fee; mint MockUSDC from the registrar docs). Then set
                that name as your primary name so the Universal Resolver reverse record forward-resolves to your wallet.
                Agent ID issuance on Sepolia requires an issuer attestation; the live BNB Chain handle above is shown
                honestly as a read-only check.
              </p>
            )}
            <p className="text-sm opacity-80">
              Unverified prepaid path (if you skip identity): max cap {prepaidCapEth} ETH, max term {prepaidHours} hour,
              a single allowlisted payee, and the cap must be fully funded up front.
            </p>
            <button className="btn btn-sm btn-outline w-fit" disabled={busy !== null} onClick={openPrepaid}>
              {busy === "prepaid" ? "Opening…" : "Open a stricter prepaid card"}
            </button>
          </div>
        </section>

        <section className="card bg-base-100 border border-base-300 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">2. Issue a verified card</h2>
            <p>
              After an identity is presented, issue a card. The cap, expiry, and allowlist are stored and enforced
              onchain.
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="form-control">
                <span className="label-text">Cap (ETH)</span>
                <input className="input input-bordered" value={capInput} onChange={e => setCapInput(e.target.value)} />
              </label>
              <label className="form-control">
                <span className="label-text">Duration (hours)</span>
                <input
                  className="input input-bordered"
                  value={durationHours}
                  onChange={e => setDurationHours(e.target.value)}
                />
              </label>
            </div>
            <div className="text-sm space-y-1">
              <div>
                Allowlisted payee (Merchant A): <Address address={merchantAddress} chain={targetNetwork} />
              </div>
              {verifiedAllowlist(targetNetwork.id, clearance?.address, merchantAddress).length > 1 && (
                <div>
                  Also allowlisted for the agent swap (Uniswap SwapRouter02):{" "}
                  <Address address={SEPOLIA_SWAP_ROUTER_02} chain={targetNetwork} />
                </div>
              )}
            </div>
            <button className="btn btn-primary w-fit" disabled={busy !== null} onClick={issueVerified}>
              {busy === "issue" ? "Issuing…" : "Issue verified card and fund the cap"}
            </button>
            {issuedCard && cardId !== undefined && (
              <div className="bg-base-200 rounded-lg p-4 text-sm space-y-1">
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

        <AgentTrade merchantAddress={merchantAddress} />

        <section className="card bg-base-100 border border-base-300 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">3. Clean payment</h2>
            <p>
              Pay Merchant A within the remaining cap. The settlement transaction hash is shown and is clickable: the
              local block explorer on Anvil, or Sepolia Etherscan on testnet.
            </p>
            <label className="form-control max-w-xs">
              <span className="label-text">Amount (ETH)</span>
              <input className="input input-bordered" value={payAmount} onChange={e => setPayAmount(e.target.value)} />
            </label>
            <button className="btn btn-primary w-fit" disabled={busy !== null || paymentLocked} onClick={cleanPay}>
              {busy === "pay" ? "Paying…" : "Pay Merchant A"}
            </button>
            {lock.hash && (
              <div className="bg-base-200 rounded-lg p-4 text-sm space-y-2">
                <div>
                  Settlement hash:{" "}
                  <SettlementHashLink hash={lock.hash} chainId={targetNetwork.id} isLocal={isLocalNetwork} />
                </div>
                {lock.settlementId && <div className="break-all opacity-70">Settlement id {lock.settlementId}</div>}
              </div>
            )}
          </div>
        </section>

        <section className="card bg-base-100 border border-base-300 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">4. Over cap or unlisted payee</h2>
            <p>
              These paths call the contract&apos;s view check and show the refusal reason here. They do not send a
              payment when the policy rejects it.
            </p>
            <div className="flex flex-wrap gap-2">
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
            <div className="text-sm opacity-70">
              Unlisted address used in this demo (not Merchant A):{" "}
              <Address address={unlistedAddress} chain={targetNetwork} />
            </div>
          </div>
        </section>

        <section className="card bg-base-100 border border-base-300 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">5. Retry without a settlement hash</h2>
            <p>
              On Anvil, confirmation is immediate, so this step lets you hold a payment before it is submitted. On
              Sepolia, wait for the transaction to confirm to get a clickable explorer hash. While a payment has a
              settlement id but no hash, a retry is refused in the UI. After confirmation, replaying the same settlement
              id is refused onchain.
            </p>
            <div className="flex flex-wrap gap-2">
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
              <div className="bg-base-200 rounded-lg p-4 text-sm space-y-1">
                <div>Lock status: {lock.status}</div>
                {lock.settlementId && <div className="break-all">Settlement id {lock.settlementId}</div>}
                {lock.hash ? (
                  <div>
                    Settlement hash:{" "}
                    <SettlementHashLink hash={lock.hash} chainId={targetNetwork.id} isLocal={isLocalNetwork} />
                  </div>
                ) : (
                  <div>No settlement hash yet.</div>
                )}
                {lock.reason && <div className="text-error">{lock.reason}</div>}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
