/** Everything the site reads from the chain, turned into the types of this app. */

import { XianClient } from "@xian-tech/client";
import { createXianRpcStore, maybeDate } from "@xian-tech/web-kit";

import { add, readAmount, type Amount } from "./amount";
import type {
  Action, Ballot, Choice, Dao, Holding, ListedDao, Member, Proposal, ProposalDetail, Rules, Status, Withdrawal
} from "./types";

export const FACTORY = import.meta.env.VITE_DAO_FACTORY ?? "con_dao_factory";
export const POWER = import.meta.env.VITE_DAO_POWER ?? "con_dao_power";
export const NATIVE = "currency";
export const PAGE = 20;

const store = createXianRpcStore({
  defaultRpcUrl: import.meta.env.VITE_XIAN_RPC_URL ?? "http://127.0.0.1:26657",
  storageKey: "xian-dao.rpc",
  createClient: (rpcUrl) => new XianClient({ rpcUrl })
});
export const { getRpcUrl, setRpcUrl, subscribeRpcEpoch, getRpcEpoch, getClient } = store;

type Raw = Record<string, unknown>;

/** Reads cost nothing and need no account, but a call always has a sender. */
const READER = "0".repeat(64);

const view = (contract: string, name: string, kwargs: Raw = {}) =>
  getClient().call({ sender: READER, contract, function: name, kwargs });

const text = (value: unknown) => (typeof value === "string" ? value : "");
const orNull = (value: unknown) => (typeof value === "string" && value ? value : null);

function readRules(raw: Raw): Rules {
  return {
    votingSeconds: Number(raw.voting_seconds),
    delaySeconds: Number(raw.delay_seconds),
    quorumPercent: readAmount(raw.quorum_percent),
    quorumVotes: readAmount(raw.quorum_votes),
    approvalPercent: readAmount(raw.approval_percent),
    proposalVotes: readAmount(raw.proposal_votes),
    earlyClose: raw.early_close === true
  };
}

export function encodeRules(rules: Rules, encode: (amount: Amount) => unknown): Raw {
  return {
    voting_seconds: rules.votingSeconds,
    delay_seconds: rules.delaySeconds,
    quorum_percent: encode(rules.quorumPercent),
    quorum_votes: encode(rules.quorumVotes),
    approval_percent: encode(rules.approvalPercent),
    proposal_votes: encode(rules.proposalVotes),
    early_close: rules.earlyClose
  };
}

function readDao(contract: string, raw: Raw): Dao {
  return {
    contract,
    name: text(raw.name),
    purpose: text(raw.purpose),
    link: text(raw.link),
    power: text(raw.power),
    book: text(raw.book),
    token: orNull(raw.token),
    rules: readRules(raw.rules as Raw),
    guardian: orNull(raw.guardian),
    proposals: Number(raw.proposals),
    totalPower: readAmount(raw.total_power)
  };
}

function readProposal(raw: Raw): Proposal {
  const votes = raw.votes as Raw;
  const result = raw.result as Raw | null;
  return {
    id: Number(raw.id),
    title: text(raw.title),
    proposer: text(raw.proposer),
    calls: Number(raw.calls),
    status: raw.status as Status,
    votes: {
      for: readAmount(votes.for),
      against: readAmount(votes.against),
      abstain: readAmount(votes.abstain)
    },
    voters: Number(raw.voters),
    quorum: readAmount(raw.quorum),
    approvalPercent: readAmount(raw.approval_percent),
    totalPower: readAmount(raw.total_power),
    delaySeconds: Number(raw.delay_seconds),
    createdAt: maybeDate(raw.created_at),
    closesAt: maybeDate(raw.closes_at),
    readyAt: maybeDate(raw.ready_at),
    expiresAt: maybeDate(raw.expires_at),
    result: result ? { by: text(result.by), at: maybeDate(result.at) } : null
  };
}

const readBallot = (raw: Raw, voter: string): Ballot => ({
  voter,
  choice: raw.choice as Choice,
  power: readAmount(raw.power),
  reason: text(raw.reason),
  at: maybeDate(raw.at)
});

const readMember = (raw: Raw): Member => ({
  account: text(raw.account),
  units: readAmount(raw.units),
  power: readAmount(raw.power),
  delegate: text(raw.delegate)
});

interface Page<T> {
  count: number;
  items: T[];
}

function readPage<T>(raw: unknown, read: (item: Raw) => T): Page<T> {
  const page = raw as { count: unknown; items: Raw[] };
  return { count: Number(page.count), items: page.items.map(read) };
}

export async function listDaos(offset = 0): Promise<Page<ListedDao>> {
  const page = await view(FACTORY, "list_daos", { offset, limit: PAGE });
  return readPage(page, (raw) => ({
    ...readDao(text(raw.contract), raw),
    creator: text(raw.creator),
    createdAt: maybeDate(raw.at)
  }));
}

export interface OpenedDao extends Dao {
  /** False for a contract that only looks like a DAO of this site. */
  genuine: boolean;
}

/** Null when there is no such DAO. A node that does not answer is an error instead. */
export async function openDao(contract: string): Promise<OpenedDao | null> {
  if (!/^con_[a-z0-9_]+$/.test(contract)) return null;
  const methods = await getClient().getContractMethods(contract).catch(() => []);
  if (!methods.some(({ name }) => name === "get_dao")) {
    await getClient().getChainId(); // Tells a missing contract from a missing node.
    return null;
  }
  const [raw, creation] = await Promise.all([
    view(contract, "get_dao"),
    view(FACTORY, "get_creation", { contract })
  ]);
  return { ...readDao(contract, raw as Raw), genuine: creation !== null };
}

export async function listProposals(contract: string, offset = 0): Promise<Page<Proposal>> {
  return readPage(await view(contract, "list_proposals", { offset, limit: PAGE }), readProposal);
}

export async function getProposal(contract: string, id: number): Promise<ProposalDetail> {
  const raw = (await view(contract, "get_proposal", { proposal_id: id })) as Raw;
  return { ...readProposal(raw), description: text(raw.description), actions: raw.actions as Action[] };
}

export async function listBallots(contract: string, id: number, offset = 0): Promise<Page<Ballot>> {
  const page = await view(contract, "list_ballots", { proposal_id: id, offset, limit: 50 });
  return readPage(page, (raw) => readBallot(raw, text(raw.voter)));
}

export async function getVoter(contract: string, id: number, account: string) {
  const raw = (await view(contract, "get_voter", { proposal_id: id, account })) as Raw;
  return {
    ballot: raw.ballot ? readBallot(raw.ballot as Raw, account) : null,
    power: readAmount(raw.power)
  };
}

export async function listMembers(dao: Dao, offset = 0): Promise<Page<Member>> {
  return readPage(await view(dao.power, "list_members", { book: dao.book, offset, limit: 100 }), readMember);
}

export async function getMember(dao: Dao, account: string): Promise<Member & { withdrawal: Withdrawal | null }> {
  const raw = (await view(dao.power, "get_account", { book: dao.book, account })) as Raw;
  const waiting = raw.withdrawal as Raw | null;
  return {
    ...readMember(raw),
    withdrawal: waiting && { amount: readAmount(waiting.amount), availableAt: maybeDate(waiting.available_at) }
  };
}

export async function getUnlockSeconds(power: string): Promise<number> {
  return Number(await getClient().getState(power, "unlock_seconds"));
}

export async function getBalance(token: string, address: string): Promise<Amount> {
  return readAmount(await getClient().getBalance(address, { contract: token }));
}

export interface Token {
  contract: string;
  name: string;
  symbol: string;
}

export async function getToken(contract: string): Promise<Token> {
  const { name, symbol } = await getClient().getTokenMetadata(contract);
  const native = contract === NATIVE;
  return {
    contract,
    name: name || (native ? "Xian" : contract),
    symbol: symbol || (native ? "XIAN" : contract)
  };
}

/** Whether the contract has the functions the DAO needs from a token. */
export async function isToken(contract: string): Promise<boolean> {
  const methods = await getClient().getContractMethods(contract).catch(() => []);
  const names = new Set(methods.map(({ name }) => name));
  return ["transfer", "transfer_from", "balance_of", "approve"].every((name) => names.has(name));
}

/**
 * What the treasury holds. XIAN and the DAO's own token always come from the
 * chain; other tokens are known only to a node with an index.
 */
export async function listHoldings(dao: Dao): Promise<{ complete: boolean; items: Holding[] }> {
  const indexed = await getClient()
    .getTokenBalances(dao.contract)
    .catch(() => ({ available: false, items: [] }));
  const contracts = new Set([NATIVE, ...(dao.token ? [dao.token] : []), ...indexed.items.map((item) => item.contract)]);
  const items = await Promise.all(
    [...contracts].map(async (contract) => ({
      ...(await getToken(contract)),
      balance: await getBalance(contract, dao.contract)
    }))
  );
  const known = (item: Holding) => item.contract === NATIVE || item.contract === dao.token;
  return { complete: indexed.available, items: items.filter((item) => known(item) || item.balance !== "0") };
}

export async function getAllowance(token: string, owner: string, spender: string): Promise<Amount> {
  return readAmount(await getClient().getState(token, "approvals", [owner, spender]));
}

export async function contractExists(contract: string): Promise<boolean> {
  return (await getClient().getContractSource(contract)) !== null;
}

export async function listFunctions(contract: string) {
  return getClient().getContractMethods(contract);
}

/** The error the call would give today if the DAO made it, or null when it would work. */
export async function tryAction(dao: Dao, action: Action): Promise<string | null> {
  const { status, result } = await getClient().simulate({ sender: dao.contract, ...action });
  return status ? String(result) : null;
}

/** All tokens there are, for the many tokens that say so. */
export async function getSupply(token: string): Promise<Amount | null> {
  const supply = readAmount(await getClient().getState(token, "metadata", ["total_supply"]));
  return supply === "0" ? null : supply;
}

export async function getChainId(): Promise<string> {
  return getClient().getChainId();
}

export const totalVotes = ({ votes }: Proposal): Amount => add(votes.for, votes.against, votes.abstain);
