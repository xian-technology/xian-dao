/** Sending a transaction through the wallet, and saying plainly how it ended. */

import {
  assertSendCallSucceeded, ConnectionClosedError, failureNotice, sendCall, UnconfirmedError, walletFailure, type Toast
} from "@xian-tech/web-kit";

import { getClient } from "./chain";
import type { Action } from "./types";

/**
 * Chi added to the simulated cost. The first call in a block that asks for the
 * block's time writes it down, and costs more than a simulation that ran after
 * another such call. A vote can also turn the result, which a simulation a
 * moment earlier does not show. Both together cost up to 190 chi.
 */
export const CHI_MARGIN = 250;

export async function send(account: string, call: Action): Promise<void> {
  const client = getClient();
  const nonce = await client.getNonce(account);
  const { estimated, simulation } = await client.estimateChi({ sender: account, ...call, nonce });
  if (simulation.status) throw new Error(String(simulation.result));
  assertSendCallSucceeded(
    await sendCall({
      ...call,
      expectedSender: account,
      chainId: await client.getChainId(),
      chiSupplied: estimated + CHI_MARGIN
    })
  );
}

const PLAIN: [RegExp, string][] = [
  [/failed to fetch|request failed|network ?error|transport/i, "The Xian node does not answer. Check your connection and try again."],
  [/insufficient|not enough|balance too low/i, "There are not enough tokens for this."]
];

/** An error in words for the person at the screen, or null when they closed the wallet dialog. */
export function explain(error: unknown): string | null {
  if (error instanceof ConnectionClosedError) return null;
  const { message } = walletFailure(error);
  const known = PLAIN.find(([pattern]) => pattern.test(message));
  return known ? known[1] : message.replace(/^(\w*(Error|Exception)\s*:?\s*)+/, "").replace(/^['"(]+|['")]+$/g, "");
}

/** What to tell about a transaction that did not succeed, or null when there is nothing to tell. */
export function ending(error: unknown): Omit<Toast, "id"> | null {
  if (error instanceof UnconfirmedError) return failureNotice(error, "");
  const message = explain(error);
  return message ? failureNotice(message, "That did not work") : null;
}
