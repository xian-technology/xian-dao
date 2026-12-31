/** Where a proposal stands, computed the same way as the contract does. */

import { add, compare, reachesPercent, share, type Amount } from "./amount";
import { dateText, fromNow } from "./time";
import type { Action, Choice, Dao, Proposal, Status } from "./types";

export interface Standing {
  /** Votes for as a share of the votes for and against. */
  approval: number;
  /** Votes for and abstentions; votes against do not count towards the quorum. */
  present: Amount;
  hasQuorum: boolean;
  hasApproval: boolean;
  passing: boolean;
}

export function standing({ votes, quorum, approvalPercent }: Proposal): Standing {
  const decided = add(votes.for, votes.against);
  const present = add(votes.for, votes.abstain);
  // Keep the proposal's recorded quorum. Exact cross multiplication gives
  // the same approval as rounding the required vote up to the nearest 10^-30.
  const hasQuorum = compare(present, quorum) >= 0;
  const hasApproval =
    compare(votes.for, votes.against) > 0 && reachesPercent(votes.for, decided, approvalPercent);
  return {
    approval: share(votes.for, decided),
    present,
    hasQuorum,
    hasApproval,
    passing: hasQuorum && hasApproval
  };
}

const FINAL = new Set<Status>(["executed", "cancelled"]);

/**
 * The status at this moment. The chain reports the one of its latest block,
 * which can be old on a network that makes blocks only when needed.
 */
export function statusAt(proposal: Proposal, now: number): Status {
  const { status, closesAt, readyAt, expiresAt, calls } = proposal;
  // The next block tells when the vote began or its result turned. Until then only the chain knows.
  if (FINAL.has(status) || !closesAt || !readyAt || !expiresAt) return status;
  if (now < closesAt.getTime()) return "active";
  if (!standing(proposal).passing) return "defeated";
  if (calls === 0) return "approved";
  if (now < readyAt.getTime()) return "queued";
  return now < expiresAt.getTime() ? "ready" : "expired";
}

export const STATUS_LABEL: Record<Status, string> = {
  active: "Voting open",
  defeated: "Not approved",
  approved: "Approved",
  queued: "Approved, waiting",
  ready: "Ready to execute",
  expired: "Expired",
  executed: "Executed",
  cancelled: "Cancelled"
};

export const CHOICES: { id: Choice; label: string }[] = [
  { id: "for", label: "For" },
  { id: "against", label: "Against" },
  { id: "abstain", label: "Abstain" }
];

const leading = ({ passing, hasApproval }: Standing) =>
  passing ? "Passing for now." : hasApproval ? "Most votes are for it, but too few took part." : "Not passing for now.";

const CLOCK_WAITS = "The clock starts with the next block";
const WAIT_WAITS = "The wait starts with the next block";

/** When voting ends, or null while the chain has not made the block that tells. */
const knownEnd = ({ closesAt }: Proposal, now: number) => (closesAt && now < closesAt.getTime() ? closesAt : null);

/** One sentence that tells where the proposal stands. */
export function verdict(proposal: Proposal, status: Status, now: number): string {
  const { readyAt, expiresAt, voters, result } = proposal;
  const current = standing(proposal);
  switch (status) {
    case "active": {
      const end = knownEnd(proposal, now);
      const left = end ? `Voting ends ${fromNow(end, now)}.` : `${CLOCK_WAITS}.`;
      return voters === 0 ? `No votes yet. ${left}` : `${leading(current)} ${left}`;
    }
    case "defeated":
      return voters === 0 ? "Not approved: nobody voted." : current.hasApproval ? "Not approved: too few votes took part." : "Not approved: too few votes were for it.";
    case "approved": return "Approved. The decision is on record.";
    case "queued": return `Approved. ${readyAt ? `It can run ${fromNow(readyAt, now)}` : WAIT_WAITS}.`;
    case "ready": return `Approved and ready to run.${expiresAt ? ` This expires ${fromNow(expiresAt, now)}.` : ""}`;
    case "expired": return "Approved, but nobody executed it in time.";
    case "executed": return result?.at ? `Approved and executed on ${dateText(result.at)}.` : "Approved and executed.";
    case "cancelled": return "Cancelled before it could run.";
  }
}

/** The next moment that matters for a proposal, or when it ended. */
export function moment(proposal: Proposal, status: Status, now: number): string {
  const { closesAt, readyAt, expiresAt, result } = proposal;
  if (status === "active") {
    const end = knownEnd(proposal, now);
    return end ? `Ends ${fromNow(end, now)}` : CLOCK_WAITS;
  }
  if (status === "queued") return readyAt ? `Can run ${fromNow(readyAt, now)}` : WAIT_WAITS;
  if (status === "ready") return expiresAt ? `Expires ${fromNow(expiresAt, now)}` : "Can run now";
  const ended = result?.at ?? closesAt;
  return ended ? dateText(ended) : "";
}

export interface Step {
  label: string;
  at: Date | null;
  /** How far the way from here to the next step is done, or 0 when this step is still ahead. */
  progress: number;
}

/** The dates of a proposal from its start to its end. */
export function timeline(proposal: Proposal, status: Status, now: number): Step[] {
  const { createdAt, closesAt, readyAt, expiresAt, calls, result } = proposal;
  const steps: { label: string; at: Date | null }[] = [{ label: "Proposed", at: createdAt }];
  if (status === "cancelled") steps.push({ label: "Cancelled", at: result?.at ?? null });
  else {
    steps.push({ label: status === "active" ? "Voting ends" : "Voting ended", at: closesAt });
    if (calls > 0 && status !== "defeated") {
      if (status !== "executed") steps.push({ label: "Can run from", at: readyAt }, { label: "Expires", at: expiresAt });
      else steps.push({ label: "Executed", at: result?.at ?? null });
    }
  }
  return steps.map(({ label, at }, index) => {
    const next = steps[index + 1]?.at;
    const reached = index === 0 || (at !== null && at.getTime() <= now);
    if (!reached) return { label, at, progress: 0 };
    const span = at && next ? next.getTime() - at.getTime() : 0;
    return { label, at, progress: span > 0 ? Math.min(1, Math.max(0.001, (now - at!.getTime()) / span)) : 1 };
  });
}

/** The guardian cannot stop the vote that replaces it. */
export const onlyChangesGuardian = (dao: Dao, actions: Action[]) =>
  actions.length === 1 && actions[0]!.contract === dao.contract && actions[0]!.function === "change_guardian";
