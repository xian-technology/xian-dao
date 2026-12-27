/** The pages as a visitor sees them. Only the node and the wallet are stand-ins. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ToastProvider } from "@xian-tech/web-kit";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { routes } from "./pages";

const ALICE = "a".repeat(64);
const BOB = "b".repeat(64);
const HOUR = 3_600_000;

const wallet = vi.hoisted(() => ({
  account: null as string | null,
  status: "ready",
  error: null as string | null,
  connect: vi.fn(),
  sent: [] as Record<string, unknown>[],
  refuses: false
}));
const node = vi.hoisted(() => ({
  answers: {} as Record<string, unknown>,
  contracts: {} as Record<string, string[]>,
  wouldFail: null as string | null,
  /** Tokens that the node's index lists for the treasury. */
  indexed: [] as string[],
  /** Tokens whose balance the node cannot read. */
  unreadable: [] as string[]
}));

vi.mock("@xian-tech/client", async (original) => ({
  ...(await original<object>()),
  XianClient: class {
    async call({ function: name }: { function: string }) {
      if (!(name in node.answers)) throw new Error("fetch failed: transport");
      return node.answers[name];
    }
    async getContractMethods(contract: string) {
      return (node.contracts[contract] ?? []).map((name) => ({ name, arguments: [] }));
    }
    async getContractSource(contract: string) { return node.contracts[contract] ? "source" : null; }
    async getChainId() { return "xian-test"; }
    async getTokenMetadata(contract: string) { return contract === "con_token" ? { name: "River", symbol: "RIVER" } : {}; }
    async getBalance(_: string, { contract }: { contract: string }) {
      if (node.unreadable.includes(contract)) throw new Error("the node is busy");
      return 500;
    }
    async getTokenBalances() { return { available: node.indexed.length > 0, items: node.indexed.map((contract) => ({ contract })) }; }
    async getState(_: string, name: string) { return name === "metadata" ? 1000000 : name === "unlock_seconds" ? 3600 : null; }
    async getNonce() { return 4; }
    async simulate() { return node.wouldFail ? { status: 1, result: node.wouldFail } : { status: 0, result: "None" }; }
    async estimateChi() { return { estimated: 1500, simulation: { status: 0, result: "None" } }; }
  }
}));
vi.mock("@xian-tech/web-kit", async (original) => ({
  ...(await original<object>()),
  useWallet: () => ({ ...wallet, connecting: false, disconnect: vi.fn(), chainId: "xian-test" }),
  sendCall: async (call: Record<string, unknown>) => {
    if (wallet.refuses) throw new Error("User rejected the request");
    wallet.sent.push(call);
    return { submitted: true, accepted: true, finalized: true, receipt: { success: true } };
  }
}));

const RULES = {
  voting_seconds: 259200, delay_seconds: 86400, quorum_percent: 20, quorum_votes: 100,
  approval_percent: 50, proposal_votes: 10, early_close: false
};
const DAO = {
  name: "River Club", purpose: "Pays for tools.", link: "", power: "con_dao_power", book: "lock-con_token",
  token: "con_token", rules: RULES, guardian: null, proposals: 1, total_power: 600
};
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();
const proposal = (changes: object = {}) => ({
  id: 1, title: "Fund the linter", proposer: BOB, calls: 1, status: "active",
  votes: { for: 100, against: 0, abstain: 0 }, voters: 1, quorum: 120, approval_percent: 50, total_power: 600,
  delay_seconds: 86400, created_at: iso(-HOUR), closes_at: iso(47 * HOUR), ready_at: iso(71 * HOUR),
  expires_at: iso(400 * HOUR), result: null, description: "It finds mistakes. See https://example.org/lint.",
  actions: [{ contract: "con_token", function: "transfer", kwargs: { amount: 250, to: ALICE } }], ...changes
});
const page = (...items: object[]) => ({ count: items.length, items });

function open(path: string) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queries}>
      <ToastProvider><RouterProvider router={router} /></ToastProvider>
    </QueryClientProvider>
  );
  return router;
}
const heading = (name: string | RegExp, level: number) => screen.findByRole("heading", { name, level });

beforeEach(() => {
  // jsdom has no dialogs yet.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  Object.assign(wallet, { account: null, status: "ready", error: null, sent: [], refuses: false });
  wallet.connect.mockReset();
  Object.assign(node, {
    wouldFail: null,
    indexed: [],
    unreadable: [],
    contracts: {
      con_club: ["get_dao", "propose", "vote"],
      con_token: ["transfer", "transfer_from", "balance_of", "approve"]
    },
    answers: {
      get_dao: DAO,
      get_creation: { creator: ALICE },
      list_daos: page({ ...DAO, contract: "con_club", creator: ALICE, at: iso(-HOUR) }),
      list_proposals: page(proposal()),
      get_proposal: proposal(),
      list_ballots: page({ voter: BOB, choice: "for", power: 100, reason: "Useful", at: iso(-HOUR) }),
      get_voter: { ballot: null, power: 300 },
      list_members: page({ account: BOB, units: 100, power: 100, delegate: BOB }),
      get_account: { account: ALICE, units: 300, power: 300, delegate: ALICE, withdrawal: null }
    }
  });
});
afterEach(cleanup);

it("opens with the DAOs and the votes that are open", async () => {
  open("/");
  const cards = await screen.findAllByRole("link", { name: /River Club/ });
  expect(cards.some((card) => card.getAttribute("href") === "/dao/con_club")).toBe(true);
  expect(await screen.findByRole("link", { name: /Fund the linter/ })).toBeTruthy();
});

it.each([
  ["lake", "/dao/con_lake"],
  ["con_river", "/dao/con_river"], // The exact name, though con_river_two matches too.
  ["con_elsewhere", "/dao/con_elsewhere"],
  ["river", "/"],
  ["", "/"]
])("opens the DAO that a search for “%s” means", async (search, path) => {
  const listed = (contract: string, name: string) => ({ ...DAO, contract, name, proposals: 0, creator: ALICE, at: iso(-HOUR) });
  node.answers.list_daos = page(listed("con_river_two", "River Two"), listed("con_river", "River"), listed("con_lake", "Lake"));
  const router = open("/");
  await heading("River Two", 3);
  const field = screen.getByLabelText("Find a DAO by name or contract");
  fireEvent.change(field, { target: { value: search } });
  fireEvent.submit(field.closest("form")!);
  await waitFor(() => expect(router.state.location.pathname).toBe(path));
});

it.each([
  ["missing", "You need a Xian wallet"],
  ["error", "Wallet not connected"]
])("explains a connection that failed: %s", async (status, title) => {
  Object.assign(wallet, { status, error: "No wallet" });
  open("/");
  expect(await screen.findByText(title)).toBeTruthy();
});

it("shows what matters about a DAO first", async () => {
  open("/dao/con_club");
  await heading("River Club", 1);
  await heading("Proposals", 2);
  await heading("Fund the linter", 3);
  expect(screen.getByText("Known contract")).toBeTruthy();
  expect(screen.getByText("600", { exact: false })).toBeTruthy();
});

it("does not know a balance that cannot be read, and still lists the others", async () => {
  Object.assign(node, { indexed: ["con_odd"], unreadable: ["con_odd"] });
  open("/dao/con_club/treasury");
  await screen.findByText("500 XIAN");
  const amounts = screen.getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell")[1]!.textContent);
  expect(amounts).toEqual(["500 XIAN", "500 RIVER", "unknown"]);
  expect(screen.getByText("+ 2 tokens", { exact: false })).toBeTruthy();
});

it("lets a payment be proposed from a balance that is unknown", async () => {
  Object.assign(node, { indexed: ["con_odd"], unreadable: ["con_odd"] });
  wallet.account = ALICE;
  open("/dao/con_club/propose");
  fireEvent.click(await screen.findByRole("button", { name: "Payment" }));
  await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>("Token").options).toHaveLength(3));
  fireEvent.change(screen.getByLabelText("Token"), { target: { value: "con_odd" } });
  expect(await screen.findByText("The treasury's balance is unknown")).toBeTruthy();
});

it("does not call an unknown balance empty before tokens are locked", async () => {
  node.unreadable = ["con_token"];
  wallet.account = ALICE;
  open("/dao/con_club");
  fireEvent.click(await screen.findByRole("button", { name: "Lock RIVER" }));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText("The balance in your wallet is unknown")).toBeTruthy();
  expect(within(dialog).queryByText("0 in your wallet")).toBeNull();
  fireEvent.change(within(dialog).getByLabelText(/Amount in RIVER/), { target: { value: "7" } });
  expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Lock 7 RIVER" }).disabled).toBe(false);
});

it("warns about a contract that did not come from the factory", async () => {
  node.answers.get_creation = null;
  open("/dao/con_club");
  await heading("River Club", 1);
  expect(screen.queryByText("Known contract")).toBeNull();
});

it.each([
  ["/nowhere", "This page does not exist"],
  ["/dao/con_nothing", "There is no DAO here"]
])("says at the top when there is nothing at %s", async (path, title) => {
  open(path);
  await heading(title, 1);
});

it("tells a silent node from a missing proposal", async () => {
  delete node.answers.get_proposal;
  open("/dao/con_club/proposals/1");
  expect(await screen.findByText(/The Xian node does not answer/)).toBeTruthy();
});

it("asks for a wallet before a vote", async () => {
  open("/dao/con_club/proposals/1");
  await heading("Fund the linter", 1);
  const panel = (await heading("Vote", 2)).closest("section")!;
  fireEvent.click(within(panel).getByRole("button", { name: "Connect wallet" }));
  expect(wallet.connect).toHaveBeenCalledOnce();
});

it("sends a vote with its reason, once a choice is made", async () => {
  wallet.account = ALICE;
  open("/dao/con_club/proposals/1");
  await heading("Vote with 300 RIVER", 2);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Choose first" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "Against" }));
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: " Too much " } });
  node.answers.get_voter = { ballot: { choice: "against", power: 300, reason: "Too much", at: iso(0) }, power: 300 };
  fireEvent.click(screen.getByRole("button", { name: "Vote against" }));
  expect(await screen.findByText("You voted against")).toBeTruthy();
  expect(wallet.sent).toEqual([{
    contract: "con_club", function: "vote", kwargs: { proposal_id: 1, choice: "against", reason: "Too much" },
    expectedSender: ALICE, chainId: "xian-test", chiSupplied: 1750
  }]);
});

it("keeps the vote open when the wallet declines", async () => {
  Object.assign(wallet, { account: ALICE, refuses: true });
  open("/dao/con_club/proposals/1");
  fireEvent.click(await screen.findByRole("radio", { name: "For" }));
  fireEvent.click(screen.getByRole("button", { name: "Vote for" }));
  expect(await screen.findByText("You declined this in your wallet.")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Vote for" }).disabled).toBe(false);
});

it("explains why an account without votes cannot vote", async () => {
  wallet.account = ALICE;
  node.answers.get_voter = { ballot: null, power: 0 };
  open("/dao/con_club/proposals/1");
  await heading("You cannot vote on this one", 2);
});

it("says beforehand that an action would fail", async () => {
  node.wouldFail = "AssertionError('Not enough balance.')";
  open("/dao/con_club/proposals/1");
  expect(await screen.findByText(/Would fail today/)).toBeTruthy();
});

it("lets anyone execute a proposal that is ready", async () => {
  wallet.account = BOB;
  node.answers.get_proposal = proposal({ closes_at: iso(-30 * HOUR), ready_at: iso(-6 * HOUR), votes: { for: 200, against: 0, abstain: 0 }, status: "ready" });
  open("/dao/con_club/proposals/1");
  fireEvent.click(await screen.findByRole("button", { name: "Execute proposal" }));
  await waitFor(() => expect(wallet.sent).toMatchObject([{ function: "execute", kwargs: { proposal_id: 1 } }]));
});

it("asks a proposer twice before cancelling", async () => {
  wallet.account = BOB;
  open("/dao/con_club/proposals/1");
  fireEvent.click(await screen.findByRole("button", { name: "Cancel proposal" }));
  expect(wallet.sent).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Yes, cancel it" }));
  await waitFor(() => expect(wallet.sent).toMatchObject([{ function: "cancel" }]));
});

it("creates a DAO from its name and token, with minimums that fit the supply", async () => {
  wallet.account = ALICE;
  open("/create");
  const create = await screen.findByRole<HTMLButtonElement>("button", { name: "Create the DAO" });
  expect(create.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Lake Club" } });
  fireEvent.change(screen.getByLabelText("Token contract"), { target: { value: "con_token" } });
  await waitFor(() => expect(create.disabled).toBe(false), { timeout: 3000 });
  fireEvent.click(create);
  await waitFor(() => expect(wallet.sent).toHaveLength(1));
  const { function: name, kwargs } = wallet.sent[0] as { function: string; kwargs: Record<string, unknown> };
  expect(name).toBe("create_dao");
  expect(kwargs).toMatchObject({ contract: "con_lake_club", name: "Lake Club", token: "con_token" });
  expect(kwargs.settings).toMatchObject({ quorum_votes: { __fixed__: "10000" }, proposal_votes: { __fixed__: "1000" } });
});

it.each(["/", "/create"])("says on %s that nobody audited the contracts and who can fix them", async (path) => {
  open(path);
  expect((await screen.findByText(/No independent expert has audited/)).textContent).toContain("only a vote of the network's validators can fix");
});

it("does not offer a contract name that is taken", async () => {
  wallet.account = ALICE;
  open("/create");
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Club" } });
  expect(await screen.findByText("This name is taken.", {}, { timeout: 3000 })).toBeTruthy();
});

it("locks no more than the wallet holds, after approving it", async () => {
  wallet.account = ALICE;
  open("/dao/con_club");
  fireEvent.click(await screen.findByRole("button", { name: "Lock RIVER" }));
  fireEvent.change(await screen.findByLabelText("Amount in RIVER"), { target: { value: "501" } });
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole<HTMLButtonElement>("button", { name: /^Lock/ }).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Amount in RIVER"), { target: { value: "20" } });
  fireEvent.click(dialog.getByRole("button", { name: "Lock 20 RIVER" }));
  await waitFor(() => expect(wallet.sent.map((call) => call.function)).toEqual(["approve", "lock"]));
});

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const calls = () => (wallet.sent[0]!.kwargs as { calls: object[] }).calls;

it("opens a proposal that pays, changes a rule and calls a contract", async () => {
  wallet.account = ALICE;
  node.answers.propose = 1;
  open("/dao/con_club/propose");
  await heading("New proposal", 1);
  expect(await screen.findByRole<HTMLButtonElement>("button", { name: "Open the vote" })).toHaveProperty("disabled", true);
  type("Title", " Pay the auditor ");

  press("Payment");
  await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>("Token").options).toHaveLength(2));
  type("Pay to", BOB);
  type("Amount", "12.5");
  type("Token", "con_token");

  press("Change rules");
  type("Voting lasts", "36");
  type("Unit of voting lasts", "3600");

  press("Contract call");
  type("Contract", "con_token");
  await screen.findByRole("option", { name: "approve" }, { timeout: 3000 });
  type("Function", "approve");

  await waitFor(() => expect(screen.getByRole("button", { name: "Open the vote" })).toHaveProperty("disabled", false));
  press("Open the vote");
  await heading("Fund the linter", 1); // The page of the new proposal.
  expect(wallet.sent[0]).toMatchObject({ function: "propose", kwargs: { title: "Pay the auditor", description: "" } });
  expect(calls()).toEqual([
    { contract: "con_token", function: "transfer", kwargs: { amount: { __fixed__: "12.5" }, to: BOB } },
    { contract: "con_club", function: "change_rules", kwargs: { settings: { voting_seconds: 129600 } } },
    { contract: "con_token", function: "approve", kwargs: {} }
  ]);
});

it("lets members add a seat and replace the profile and guardian", async () => {
  wallet.account = ALICE;
  node.answers.propose = 1;
  node.answers.get_dao = { ...DAO, token: null, book: "seat-con_club", rules: { ...RULES, quorum_votes: 0, proposal_votes: 0 } };
  open("/dao/con_club/propose");
  await heading("New proposal", 1);
  type("Title", "Renew");
  press("Change a seat");
  type("Member", BOB);
  type("Votes", "2");
  press("Change profile");
  type("Name", "Lake Club");
  press("Change guardian");
  type("New guardian", BOB);
  press("Payment");
  press("Remove payment");
  await waitFor(() => expect(screen.getByRole("button", { name: "Open the vote" })).toHaveProperty("disabled", false));
  press("Open the vote");
  await waitFor(() => expect(wallet.sent).toHaveLength(1));
  expect(calls()).toEqual([
    { contract: "con_dao_power", function: "set_seats", kwargs: { account: BOB, seats: 2 } },
    { contract: "con_club", function: "change_profile", kwargs: { name: "Lake Club", purpose: "Pays for tools.", link: "" } },
    { contract: "con_club", function: "change_guardian", kwargs: { account: BOB } }
  ]);
});

it("says how many votes a proposal takes", async () => {
  wallet.account = ALICE;
  node.answers.get_account = { account: ALICE, units: 3, power: 3, delegate: ALICE, withdrawal: null };
  open("/dao/con_club/propose");
  expect(await screen.findByText(/Proposing takes 10 RIVER\. You have 3\./)).toBeTruthy();
});

it("creates a council from a list of members", async () => {
  wallet.account = ALICE;
  open("/create");
  await heading("Create a DAO", 1);
  type("Name", "Council");
  fireEvent.click(screen.getByRole("radio", { name: /Named members/ }));
  press("Add my account");
  press("Member");
  type("Member 2", BOB);
  fireEvent.change(screen.getAllByLabelText("Votes")[1]!, { target: { value: "3" } });
  fireEvent.click(screen.getAllByRole("radio").at(-1)!);
  await waitFor(() => expect(screen.getByRole("button", { name: "Create the DAO" })).toHaveProperty("disabled", false), { timeout: 3000 });
  press("Create the DAO");
  await waitFor(() => expect(wallet.sent).toMatchObject([{ kwargs: { contract: "con_council", seats: { [ALICE]: 1, [BOB]: 3 } } }]));
});

it.each([
  ["Unlock", async () => { type("Amount in RIVER", "300"); press("Unlock 300 RIVER"); }, { function: "unlock", kwargs: { token: "con_token", amount: { __fixed__: "300" } } }],
  ["Delegate", async () => { type("Account that votes for you", BOB); fireEvent.click(screen.getAllByRole("button", { name: "Delegate" }).at(-1)!); }, { function: "delegate", kwargs: { book: "lock-con_token", to: BOB } }]
])("%s moves the votes and closes the dialog", async (button, fill, call) => {
  wallet.account = ALICE;
  open("/dao/con_club");
  fireEvent.click(await screen.findByRole("button", { name: button }));
  await screen.findByRole("dialog");
  await fill();
  await waitFor(() => expect(wallet.sent).toMatchObject([{ contract: "con_dao_power", ...call }]));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it.each([
  ["Withdraw", -1000, "withdraw"],
  ["Lock again", HOUR, "cancel_unlock"]
])("offers to %s tokens that are being unlocked", async (button, offset, name) => {
  wallet.account = ALICE;
  node.answers.get_account = {
    account: ALICE, units: 300, power: 0, delegate: BOB, withdrawal: { amount: 40, available_at: iso(offset) }
  };
  open("/dao/con_club");
  fireEvent.click(await screen.findByRole("button", { name: button }));
  await waitFor(() => expect(wallet.sent).toMatchObject([{ function: name, kwargs: { token: "con_token" } }]));
  expect(screen.queryByRole("button", { name: "Withdraw" }) === null).toBe(offset > 0);
  expect(screen.getByText("Someone else votes for you.")).toBeTruthy();
});

it("changes a delegation while nothing is locked", async () => {
  wallet.account = ALICE;
  node.answers.get_account = { account: ALICE, units: 0, power: 0, delegate: BOB, withdrawal: null };
  open("/dao/con_club");
  expect(await screen.findByText(/Lock RIVER to vote/)).toBeTruthy();
  expect(screen.getByText("Voting for you")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Delegate" }));
  fireEvent.click(await screen.findByRole("button", { name: "Take my votes back" }));
  await waitFor(() => expect(wallet.sent).toMatchObject([{ function: "delegate", kwargs: { book: "lock-con_token", to: ALICE } }]));
});

it("offers no delegation to an account without votes", async () => {
  wallet.account = ALICE;
  node.answers.get_account = { account: ALICE, units: 0, power: 0, delegate: ALICE, withdrawal: null };
  open("/dao/con_club");
  expect(await screen.findByText(/Lock RIVER to vote/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Delegate" })).toBeNull();
});

it.each([
  ["treasury", "Add to the treasury"],
  ["members", "16%"],
  ["rules", "There is no guardian. Nobody can stop an approved proposal."]
])("shows the %s of a DAO", async (tab, text) => {
  open(`/dao/con_club/${tab}`);
  expect(await screen.findByText(text)).toBeTruthy();
});

it("asks for another node by address", async () => {
  open("/");
  fireEvent.click(await screen.findByRole("button", { name: "Network: xian-test" }));
  type("Address", "node");
  expect(screen.getByRole("button", { name: "Use this node" })).toHaveProperty("disabled", true);
  type("Address", "http://127.0.0.1:26657");
  press("Use this node");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("shows the connected account and lets it go", async () => {
  wallet.account = ALICE;
  open("/");
  fireEvent.click(await screen.findByRole("button", { name: /aaaa/ }));
  expect(screen.getByText(ALICE)).toBeTruthy();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByText(ALICE)).toBeNull();
});
