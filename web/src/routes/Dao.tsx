import { useWallet } from "@xian-tech/web-kit";
import { ArrowUpRight, BadgeCheck, Plus } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Link, NavLink, Outlet, useOutletContext, useParams } from "react-router-dom";

import { Account, Empty, Loading, Money, Notice } from "../components/parts";
import { More, ProposalRow } from "../components/ProposalRow";
import { YourVotes } from "../components/YourVotes";
import { safeLink } from "../lib/address";
import { format, headline, percent, share } from "../lib/amount";
import type { OpenedDao } from "../lib/chain";
import { useDao, useHoldings, useMembers, useNow, useProposals, useTitle, useUnit } from "../lib/hooks";
import { statusAt } from "../lib/proposal";
import { explainRules } from "../lib/rules";

export const useOpenedDao = () => useOutletContext<OpenedDao>();

/** Loads the DAO in the address for all pages below it. */
export function DaoRoute() {
  const { contract = "" } = useParams();
  const { data: dao, error, refetch } = useDao(contract);
  if (dao) return <Outlet context={dao} />;
  return (
    <div className="band page">
      {dao === null
        ? <Empty page title="There is no DAO here" actions={<Link className="button compact" to="/">All DAOs</Link>}><code>{contract}</code> is not a DAO on this network.</Empty>
        : <Loading error={error} retry={() => void refetch()} height={110} />}
    </div>
  );
}

export function DaoLayout() {
  const dao = useOpenedDao();
  const { account } = useWallet();
  const link = safeLink(dao.link);
  useTitle(dao.name);
  const base = `/dao/${dao.contract}`;
  return (
    <div className="band page">
      <header className="dao-head">
        <div>
          <h1 className="display">{dao.name}</h1>
          {dao.purpose && <p className="purpose">{dao.purpose}</p>}
          <div className="dao-meta">
            <Account address={dao.contract} />
            {dao.genuine && <span className="genuine" title="Created by the DAO factory, so it runs the known contract."><BadgeCheck size={16} aria-hidden="true" /> Known contract</span>}
            {link && <a href={link} target="_blank" rel="noreferrer nofollow">{new URL(link).host}<ArrowUpRight size={14} aria-hidden="true" style={{ display: "inline" }} /></a>}
          </div>
        </div>
        <Link className="button" to={`${base}/propose`} viewTransition><Plus size={18} aria-hidden="true" /> New proposal</Link>
      </header>
      {!dao.genuine && <div style={{ marginTop: 24 }}><Notice alert>This contract was not created here. It can behave differently from what this page says. Do not lock tokens unless you have read its code.</Notice></div>}
      <Facts dao={dao} />
      <nav className="tabs" aria-label={dao.name}>
        <NavLink to={base} end preventScrollReset>Proposals</NavLink>
        <NavLink to={`${base}/treasury`} preventScrollReset>Treasury</NavLink>
        <NavLink to={`${base}/members`} preventScrollReset>Members</NavLink>
        <NavLink to={`${base}/rules`} preventScrollReset>Rules</NavLink>
      </nav>
      <div className="columns">
        <div><Outlet context={dao} /></div>
        <aside className={account ? "first" : undefined}><YourVotes dao={dao} /></aside>
      </div>
    </div>
  );
}

function Facts({ dao }: { dao: OpenedDao }) {
  const holdings = useHoldings(dao);
  const members = useMembers(dao);
  const proposals = useProposals(dao.contract);
  const unit = useUnit(dao);
  const now = useNow();
  const open = proposals.items?.filter((proposal) => statusAt(proposal, now) === "active").length;
  // The first holding is always XIAN; a DAO that keeps only its own token shows that one.
  const [native, own] = holdings.data?.items ?? [];
  const main = native?.balance === "0" && own && own.balance !== "0" ? own : native;
  const others = holdings.data?.items.filter((item) => item !== main && item.balance !== "0").length ?? 0;
  const fact = (label: string, value: ReactNode) => <div><dt>{label}</dt><dd>{value ?? "–"}</dd></div>;
  return (
    <dl className="facts">
      {fact("Treasury", main && (main.balance === null ? "unknown" : <>{headline(main.balance)}<small>{main.symbol}{others > 0 && ` + ${others} ${others === 1 ? "token" : "tokens"}`}</small></>))}
      {fact("Open votes", open)}
      {fact("Members", members.items && members.count)}
      {fact("Total votes", <>{headline(dao.totalPower)}{dao.token && <small>{unit}</small>}</>)}
    </dl>
  );
}

export function Proposals() {
  const dao = useOpenedDao();
  const proposals = useProposals(dao.contract);
  if (!proposals.items) return <Loading error={proposals.error} retry={proposals.retry} />;
  if (!proposals.items.length) {
    return (
      <Empty title="Nothing to vote on yet" actions={<Link className="button compact" to={`/dao/${dao.contract}/propose`} viewTransition>Write the first proposal</Link>}>
        {dao.totalPower === "0" ? "No one has votes yet. Lock tokens first, then make a proposal." : "A proposal can pay someone, change a rule or simply record a decision."}
      </Empty>
    );
  }
  return (
    <>
      <h2 className="sr-only">Proposals</h2>
      {proposals.items.map((proposal) => <ProposalRow key={proposal.id} contract={dao.contract} proposal={proposal} />)}
      <More more={proposals.more} busy={proposals.loadingMore} />
    </>
  );
}

export function Treasury() {
  const dao = useOpenedDao();
  const holdings = useHoldings(dao);
  if (!holdings.data) return <Loading error={holdings.error} retry={() => void holdings.refetch()} />;
  return (
    <div className="stack" style={{ gap: 28 }}>
      <table className="table">
        <thead><tr><th>Token</th><th className="right">Amount</th></tr></thead>
        <tbody>
          {holdings.data.items.map((item) => (
            <tr key={item.contract}>
              <td><b>{item.name}</b><br /><Account address={item.contract} /></td>
              <td className="right">{item.balance === null ? <span className="muted">unknown</span> : <Money amount={item.balance} token={item.contract} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!holdings.data.complete && <Notice>This node keeps no index, so other tokens the treasury may hold are not listed.</Notice>}
      <div>
        <h2 className="title">Add to the treasury</h2>
        <p className="muted" style={{ marginTop: 6 }}>Send any token to this address. Only an approved proposal can take it out again{dao.token && ", so do not send tokens you want to vote with: lock those instead"}.</p>
        <p style={{ marginTop: 12 }}><Account address={dao.contract} /></p>
      </div>
    </div>
  );
}

export function Members() {
  const dao = useOpenedDao();
  const members = useMembers(dao);
  const unit = useUnit(dao);
  if (!members.items) return <Loading error={members.error} retry={members.retry} />;
  if (!members.items.length) return <Empty title="No members yet">Whoever locks {unit} becomes a member.</Empty>;
  const sorted = [...members.items].sort((a, b) => share(b.power, dao.totalPower) - share(a.power, dao.totalPower));
  return (
    <>
      <table className="table">
        <thead><tr><th>Account</th><th className="wide-only">Share of all votes</th><th className="right">Votes</th></tr></thead>
        <tbody>
          {sorted.map(({ account, power, delegate }) => {
            const part = share(power, dao.totalPower);
            return (
              <tr key={account}>
                <td><Account address={account} />{delegate !== account && <div className="small muted">Delegates to <Account address={delegate} /></div>}</td>
                <td className="wide-only" style={{ width: "34%" }}><div className="power-bar"><i style={{ "--w": `${part * 100}%` } as CSSProperties} /></div></td>
                <td className="right"><b>{format(power)}</b><br /><span className="small muted">{percent(part)}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <More more={members.more} busy={members.loadingMore} />
    </>
  );
}

export function RulesPage() {
  const dao = useOpenedDao();
  const unit = useUnit(dao);
  return (
    <div className="stack" style={{ gap: 32 }}>
      <ul className="rule-list">
        <li>{dao.token ? <>One locked {unit} is one vote.</> : "Members have seats. A proposal can add, change or remove them."}</li>
        {explainRules(dao.rules, unit).map((rule) => <li key={rule}>{rule}</li>)}
        <li>{dao.guardian ? <>The guardian <Account address={dao.guardian} /> can cancel a proposal before it runs. It cannot stop a vote that replaces it.</> : "There is no guardian. Nobody can stop an approved proposal."}</li>
      </ul>
      <p className="muted">Rules change only by vote. A change never touches proposals that already exist.</p>
      <div className="actions"><Link className="button ghost compact" to={`/dao/${dao.contract}/propose?action=rules`} viewTransition>Propose a change</Link></div>
    </div>
  );
}

