import { getParsedError } from "~~/utils/scaffold-eth";

export function kindLabel(kind: number | undefined, label: string | undefined): string {
  if (!kind) return "Unverified";
  if (kind === 1) return label ? `ENS ${label}` : "ENS";
  if (kind === 2) return label ? `.ai Agent ID ${label}` : ".ai Agent ID";
  if (kind === 3) return label ? `ENS and .ai Agent ID ${label}` : "ENS and .ai Agent ID";
  return "Unverified";
}

export function laneLabel(lane: number | undefined): string {
  if (lane === 1) return "Verified";
  if (lane === 2) return "Prepaid (stricter)";
  return "None";
}

export function formatExpiry(expiry: bigint | undefined): string {
  if (expiry === undefined) return "—";
  const date = new Date(Number(expiry) * 1000);
  return `${date.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} (Asia/Shanghai)`;
}

export function policyMessage(error: unknown): string {
  const parsed = getParsedError(error);
  const rejected = parsed.match(/PolicyRejected\((.*)\)/s);
  if (rejected?.[1]) {
    return rejected[1].replace(/^"+|"+$/g, "").trim() || parsed;
  }
  const unauthorized = parsed.match(/Unauthorized\((.*)\)/s);
  if (unauthorized?.[1]) {
    return unauthorized[1].replace(/^"+|"+$/g, "").trim() || parsed;
  }
  return parsed;
}
