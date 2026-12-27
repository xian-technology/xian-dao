import { ConnectionClosedError, sendCall, UnconfirmedError } from "@xian-tech/web-kit";
import { beforeEach, expect, test, vi } from "vitest";

import { getClient } from "./chain";
import { CHI_MARGIN, ending, explain, send } from "./send";

vi.mock("@xian-tech/web-kit", async (load) => ({ ...(await load<object>()), sendCall: vi.fn() }));

const call = { contract: "con_club", function: "vote", kwargs: { proposal_id: 1, choice: "for" } };
const client = getClient();
const finished = { submitted: true, finalized: true, receipt: { success: true, message: "" } };

beforeEach(() => {
  vi.spyOn(client, "getNonce").mockResolvedValue(7);
  vi.spyOn(client, "getChainId").mockResolvedValue("xian-local");
  vi.spyOn(client, "estimateChi").mockResolvedValue({ estimated: 1500, simulation: { status: 0, result: null } });
  vi.mocked(sendCall).mockReset().mockResolvedValue(finished as never);
});

test("the wallet gets the simulated cost and a margin, for this account and network", async () => {
  await send("me", call);
  expect(client.estimateChi).toHaveBeenCalledWith({ sender: "me", ...call, nonce: 7 });
  expect(sendCall).toHaveBeenCalledWith({
    ...call, expectedSender: "me", chainId: "xian-local", chiSupplied: 1500 + CHI_MARGIN
  });
});

test("a call that would fail never reaches the wallet", async () => {
  vi.mocked(client.estimateChi).mockResolvedValue({ estimated: 10, simulation: { status: 1, result: "Voting is over." } });
  await expect(send("me", call)).rejects.toThrow("Voting is over.");
  expect(sendCall).not.toHaveBeenCalled();
});

test("a transaction that failed on chain is an error", async () => {
  vi.mocked(sendCall).mockResolvedValue({ ...finished, receipt: { success: false, message: "You have already voted." } } as never);
  await expect(send("me", call)).rejects.toThrow("You have already voted.");
});

test("errors read as sentences", () => {
  expect(explain(new Error("AssertionError: Voting is over."))).toBe("Voting is over.");
  expect(explain(new Error("AssertionError('Voting period is outside its limits.')"))).toBe("Voting period is outside its limits.");
  expect(explain(new Error("user rejected the request"))).toBe("You declined this in your wallet.");
  expect(explain(new TypeError("Failed to fetch"))).toMatch(/node does not answer/);
  expect(explain(new Error("request failed for http://127.0.0.1:1/status"))).toMatch(/node does not answer/);
  expect(explain("plain")).toBe("plain");
});

test("closing the wallet dialog is no error to report", () => {
  expect(explain(new ConnectionClosedError())).toBeNull();
});

test("a transaction that may have run is not called a failure", () => {
  const unanswered = new UnconfirmedError("The transaction may have been sent. The wallet reported: Failed to fetch");
  expect(ending(unanswered)).toMatchObject({ kind: "warning", title: "Not confirmed yet", message: unanswered.message });
});

test("a transaction that no block has yet is not called a failure", async () => {
  vi.mocked(sendCall).mockResolvedValue({ submitted: true, admission: "accepted", finalized: false } as never);
  const pending = await send("me", call).catch((error: unknown) => error);
  expect(ending(pending)).toMatchObject({ kind: "warning", message: expect.stringMatching(/was sent/) });
});

test("a real failure and a closed dialog", () => {
  expect(ending(new Error("Voting is over."))).toMatchObject({ kind: "error", title: "That did not work", message: "Voting is over." });
  expect(ending(new ConnectionClosedError())).toBeNull();
});
