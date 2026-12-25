import type { Dao, Proposal } from "./types";

/** Examples shared by the tests. */
export const proposal = (changes: Partial<Proposal> = {}): Proposal => ({
  id: 1,
  title: "A proposal",
  proposer: "a".repeat(64),
  calls: 1,
  status: "active",
  votes: { for: "0", against: "0", abstain: "0" },
  voters: 0,
  quorum: "120",
  approvalPercent: "50",
  totalPower: "600",
  delaySeconds: 86400,
  createdAt: new Date("2027-01-01T00:00:00Z"),
  closesAt: new Date("2027-01-04T00:00:00Z"),
  readyAt: new Date("2027-01-05T00:00:00Z"),
  expiresAt: new Date("2027-01-19T00:00:00Z"),
  result: null,
  ...changes
});

export const dao: Dao = {
  contract: "con_club",
  name: "Club",
  purpose: "",
  link: "",
  power: "con_dao_power",
  book: "lock-con_token",
  token: "con_token",
  rules: {
    votingSeconds: 259200,
    delaySeconds: 86400,
    quorumPercent: "20",
    quorumVotes: "100",
    approvalPercent: "50",
    proposalVotes: "10",
    earlyClose: false
  },
  guardian: null,
  proposals: 1,
  totalPower: "600"
};
