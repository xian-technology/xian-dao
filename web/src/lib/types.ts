import type { Amount } from "./amount";

export type Choice = "for" | "against" | "abstain";
export type Status =
  | "active" | "defeated" | "approved" | "queued" | "ready" | "expired" | "executed" | "cancelled";

/** Contract arguments, encoded the way the wallet expects them. */
export type Kwargs = Record<string, unknown>;

/** One call an approved proposal makes in the name of the DAO. */
export interface Action {
  contract: string;
  function: string;
  kwargs: Kwargs;
}

export interface Rules {
  votingSeconds: number;
  delaySeconds: number;
  quorumPercent: Amount;
  quorumVotes: Amount;
  approvalPercent: Amount;
  proposalVotes: Amount;
  earlyClose: boolean;
}

export interface Dao {
  contract: string;
  name: string;
  purpose: string;
  link: string;
  /** The contract that keeps the votes, and the book the DAO uses in it. */
  power: string;
  book: string;
  /** The token that votes, or null when members have seats. */
  token: string | null;
  rules: Rules;
  guardian: string | null;
  proposals: number;
  totalPower: Amount;
}

/** A DAO that the factory created, so it runs the known contract. */
export interface ListedDao extends Dao {
  creator: string;
  createdAt: Date | null;
}

export interface Proposal {
  id: number;
  title: string;
  proposer: string;
  calls: number;
  /** What the chain said at its latest block. `statusAt` gives the status now. */
  status: Status;
  votes: Record<Choice, Amount>;
  voters: number;
  quorum: Amount;
  approvalPercent: Amount;
  totalPower: Amount;
  delaySeconds: number;
  createdAt: Date | null;
  /** Unknown only in the block that holds the proposal. */
  closesAt: Date | null;
  readyAt: Date | null;
  expiresAt: Date | null;
  result: { by: string; at: Date | null } | null;
}

export interface ProposalDetail extends Proposal {
  description: string;
  actions: Action[];
}

export interface Ballot {
  voter: string;
  choice: Choice;
  power: Amount;
  reason: string;
  at: Date | null;
}

export interface Member {
  account: string;
  /** Locked tokens or seats of its own. */
  units: Amount;
  /** Votes it can cast, including those others handed to it. */
  power: Amount;
  delegate: string;
}

export interface Withdrawal {
  amount: Amount;
  availableAt: Date | null;
}

export interface Holding {
  contract: string;
  symbol: string;
  name: string;
  /** Null when it could not be read. */
  balance: Amount | null;
}
