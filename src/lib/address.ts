import { normalizeXianRecipient } from "@xian-tech/client";

const ACCOUNT = /^[0-9a-f]{64}$/;
const CONTRACT = /^con_[a-z0-9_]{1,60}$/;

/** The account or contract in a field, or null. A payment to a mistyped address would be lost. */
export function parseAddress(text: string): string | null {
  const address = normalizeXianRecipient(text);
  return ACCOUNT.test(address) || CONTRACT.test(address) ? address : null;
}

/** A contract name for a DAO called `name`. */
export function contractName(name: string): string {
  const slug = name.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return slug ? `con_${slug}`.slice(0, 64).replace(/_+$/, "") : "";
}

export const isContractName = (text: string) => CONTRACT.test(text);

/** A link is shown only when it leads to an ordinary website. */
export function safeLink(link: string): string | null {
  try {
    const url = new URL(link);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
