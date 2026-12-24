import { createUseRpcEpoch, useToasts, useWallet } from "@xian-tech/web-kit";
import { useInfiniteQuery, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";

import * as chain from "./chain";
import { explain, send } from "./send";
import type { Action, Dao } from "./types";

const useRpcEpoch = createUseRpcEpoch(chain);

/** A read from the chain. Another node starts over; open pages refresh themselves. */
function useRead<T>(key: unknown[], read: () => Promise<T>, options: Partial<UseQueryOptions<T>> = {}) {
  const epoch = useRpcEpoch();
  return useQuery<T>({ queryKey: [epoch, ...key], queryFn: read, ...options });
}

/** A list that loads page by page. `next` is undefined once everything is there. */
function usePages<T>(key: unknown[], read: (offset: number) => Promise<{ count: number; items: T[] }>, refetchInterval?: number) {
  const epoch = useRpcEpoch();
  const query = useInfiniteQuery({
    queryKey: [epoch, ...key],
    queryFn: ({ pageParam }) => read(pageParam),
    initialPageParam: 0,
    getNextPageParam: ({ count }, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < count ? loaded : undefined;
    },
    refetchInterval
  });
  return {
    items: query.data?.pages.flatMap((page) => page.items),
    count: query.data?.pages.at(-1)?.count ?? 0,
    error: query.error,
    retry: () => void query.refetch(),
    more: query.hasNextPage ? () => void query.fetchNextPage() : undefined,
    loadingMore: query.isFetchingNextPage
  };
}

export const useDaos = () => usePages(["daos"], chain.listDaos, 30_000);
export const useProposals = (contract: string) =>
  usePages(["proposals", contract], (offset) => chain.listProposals(contract, offset), 10_000);
export const useBallots = (contract: string, id: number) =>
  usePages(["ballots", contract, id], (offset) => chain.listBallots(contract, id, offset), 6_000);
export const useMembers = (dao: Dao) => usePages(["members", dao.book], (offset) => chain.listMembers(dao, offset));

export const useDao = (contract: string) =>
  useRead(["dao", contract], () => chain.openDao(contract), { refetchInterval: 15_000 });
export const useProposal = (contract: string, id: number) =>
  useRead(["proposal", contract, id], () => chain.getProposal(contract, id), { refetchInterval: 6_000 });
export const useVoter = (contract: string, id: number, account: string | null) =>
  useRead(["voter", contract, id, account], () => chain.getVoter(contract, id, account!), { enabled: account !== null });
export const useMember = (dao: Dao, account: string | null) =>
  useRead(["member", dao.book, account], () => chain.getMember(dao, account!), { enabled: account !== null });
export const useBalance = (token: string | null, account: string | null) =>
  useRead(["balance", token, account], () => chain.getBalance(token!, account!), { enabled: token !== null && account !== null });
export const useToken = (contract: string | null) =>
  useRead(["token", contract], () => chain.getToken(contract!), { enabled: contract !== null, staleTime: Infinity });
export const useHoldings = (dao: Dao) => useRead(["holdings", dao.contract], () => chain.listHoldings(dao));
export const useUnlockSeconds = (power: string) =>
  useRead(["unlock", power], () => chain.getUnlockSeconds(power), { staleTime: Infinity });
export const useChainId = () => useRead(["chain"], chain.getChainId, { refetchInterval: 20_000 });
export const useFunctions = (contract: string | null) =>
  useRead(["functions", contract], () => chain.listFunctions(contract!), { enabled: contract !== null, retry: false });
export { useRead };

/** What one vote is called: the symbol of the token, or plainly a vote. */
export function useUnit(dao: Dao): string {
  const token = useToken(dao.token);
  return dao.token ? token.data?.symbol ?? "tokens" : "votes";
}

/** The time in milliseconds, once a second. One clock serves the page. */
let time = Date.now();
const watchers = new Set<() => void>();
let ticking: ReturnType<typeof setInterval> | undefined;

function watchClock(watcher: () => void) {
  watchers.add(watcher);
  if (ticking === undefined) {
    time = Date.now(); // The clock stood still while nobody watched it.
    ticking = setInterval(() => {
      time = Date.now();
      for (const each of watchers) each();
    }, 1000);
  }
  return () => {
    watchers.delete(watcher);
    if (watchers.size) return;
    clearInterval(ticking);
    ticking = undefined;
  };
}
export const useNow = () => useSyncExternalStore(watchClock, () => time);

/**
 * Sends calls one after another as the connected account, or connects a wallet
 * first. `busy` names the action that waits for the wallet or the chain.
 */
export function useSend() {
  const wallet = useWallet();
  const toasts = useToasts();
  const queries = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  async function run(name: string, calls: Action[] | ((account: string) => Promise<Action[]>), done: string) {
    setBusy(name);
    for (const { id } of toasts.toasts) toasts.dismiss(id);
    try {
      const account = wallet.account ?? (await wallet.connect());
      if (!account) return false;
      for (const call of typeof calls === "function" ? await calls(account) : calls) await send(account, call);
      toasts.push({ kind: "success", title: done });
      return true;
    } catch (error) {
      const message = explain(error);
      if (message) toasts.push({ kind: "error", title: "That did not work", message, autoDismissMs: 12_000 });
      return false;
    } finally {
      setBusy(null);
      void queries.invalidateQueries();
    }
  }
  return { busy, run };
}

/** The title in the browser tab. */
export function useTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · Xian DAO` : "Xian DAO: decide together what happens with shared funds";
  }, [title]);
}

/** The text after it stood still for a moment, so typing does not ask the node for every letter. */
export function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 350);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}
