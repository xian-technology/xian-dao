import { useQueries } from "@tanstack/react-query";
import { Ban, Camera, Clock, FileSearch, Lock, Search, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { HeroArt } from "../components/HeroArt";
import { Empty, Loading, NoAudit } from "../components/parts";
import { More, ProposalRow } from "../components/ProposalRow";
import { isContractName } from "../lib/address";
import { headline } from "../lib/amount";
import { getRpcUrl, listProposals } from "../lib/chain";
import { useDaos, useNow, useTitle, useToken } from "../lib/hooks";
import { statusAt } from "../lib/proposal";
import type { ListedDao, Proposal } from "../lib/types";

export default function Home() {
  useTitle(undefined);
  return (
    <>
      <section className="band hero">
        <div className="enter">
          <h1>Shared funds, moved by <span className="inked">vote</span>.</h1>
          <p className="lead">A DAO holds money for a group. Its members decide together what happens with it, and the contract does exactly what they approved.</p>
          <div className="actions">
            <Link className="button" to="/create" viewTransition>Create a DAO</Link>
            <a className="button ghost" href="#daos">Browse DAOs</a>
          </div>
        </div>
        <HeroArt />
      </section>
      <Directory />
      <HowItWorks />
      <Protections />
      <section className="band closing">
        <h2 className="display">Decide together from day one.</h2>
        <p>A name, who votes and three rules. One transaction puts it on the chain.</p>
        <Link className="button" to="/create" viewTransition>Create a DAO</Link>
      </section>
    </>
  );
}

/** The one contract a search means, or null while it could mean several. */
function searched(wanted: string, found: ListedDao[]): string | null {
  if (found.length === 1) return found[0]!.contract;
  const exact = found.some(({ contract }) => contract === wanted);
  return exact || (found.length === 0 && isContractName(wanted)) ? wanted : null;
}

function Directory() {
  const daos = useDaos();
  const [search, setSearch] = useState("");
  const navigate = useNavigate();
  const listed = daos.items ?? [];
  const wanted = search.trim().toLowerCase();
  const found = listed.filter(({ name, contract }) => `${name} ${contract}`.toLowerCase().includes(wanted));

  const open = useOpenVotes(listed);
  return (
    <>
      {open.length > 0 && (
        <section className="band" style={{ paddingBottom: 0 }}>
          <div className="list-head"><h2 className="title">Open for votes now</h2></div>
          {open.slice(0, 4).map(({ dao, proposal }) => (
            <ProposalRow key={`${dao.contract}-${proposal.id}`} contract={dao.contract} proposal={proposal} dao={dao.name} />
          ))}
        </section>
      )}
      <section className="band" id="daos">
        <div className="directory-bar">
          <h2 className="display">DAOs</h2>
          <form className="search" role="search" onSubmit={(event) => {
            event.preventDefault();
            const contract = searched(wanted, found);
            if (contract) void navigate(`/dao/${contract}`, { viewTransition: true });
          }}>
            <Search size={18} aria-hidden="true" />
            <input className="input" type="search" placeholder="Name or contract" aria-label="Find a DAO by name or contract" value={search} onChange={(event) => setSearch(event.target.value)} />
          </form>
        </div>
        {!daos.items ? <Loading error={daos.error} retry={daos.retry} height={200} rows={1} /> : (
          <>
            {found.length > 0 && (
              <div className="ruled">
                {found.map((dao) => <DaoCell key={dao.contract} dao={dao} open={open.filter((each) => each.dao === dao).length} />)}
              </div>
            )}
            {found.length === 0 && (wanted
              ? <Empty title="No DAO with this name here">Type its full contract name, like con_river_dao, and press Enter to open it.</Empty>
              : <Empty title="No DAO yet" actions={<Link className="button compact" to="/create">Create the first one</Link>}>Nobody has created a DAO on this network.</Empty>)}
            <More more={daos.more} busy={daos.loadingMore} />
          </>
        )}
      </section>
    </>
  );
}

/** Open votes of the listed DAOs, the ones that end first on top. */
function useOpenVotes(daos: ListedDao[]) {
  const now = useNow();
  const lists = useQueries({
    queries: daos.map(({ contract, proposals }) => ({
      queryKey: [getRpcUrl(), "open", contract, proposals],
      queryFn: () => listProposals(contract),
      enabled: proposals > 0,
      refetchInterval: 20_000
    }))
  });
  const end = (proposal: Proposal) => proposal.closesAt?.getTime() ?? Infinity;
  return daos
    .flatMap((dao, index) => (lists[index]?.data?.items ?? []).map((proposal) => ({ dao, proposal })))
    .filter(({ proposal }) => statusAt(proposal, now) === "active")
    .sort((a, b) => end(a.proposal) - end(b.proposal));
}

function DaoCell({ dao, open }: { dao: ListedDao; open: number }) {
  const token = useToken(dao.token);
  return (
    <Link className="cell dao-cell" to={`/dao/${dao.contract}`} viewTransition>
      <span className={open ? "status active" : "status"}>{open ? `${open} open ${open === 1 ? "vote" : "votes"}` : "No open votes"}</span>
      <h3 className="title">{dao.name}</h3>
      <p>{dao.purpose}</p>
      <code className="small muted">{dao.contract}</code>
      <dl>
        <div><dt>Votes</dt><dd>{headline(dao.totalPower)}{dao.token && ` ${token.data?.symbol ?? ""}`}</dd></div>
        <div><dt>Proposals</dt><dd>{dao.proposals}</dd></div>
      </dl>
    </Link>
  );
}

const STEPS = [
  ["Propose", "A member writes down what should happen, such as a payment to an account."],
  ["Vote", "Members vote for, against or abstain. Every vote is public and final."],
  ["Wait", "An approved proposal waits before it runs. Whoever disagrees has time to act."],
  ["Execute", "Anyone can start it now. The contract makes exactly the calls that were voted on."]
] as const;

const HowItWorks = () => (
  <section className="band" id="how">
    <div className="heading"><h2>From idea to payment</h2><p>Every decision takes the same path, whoever makes it.</p></div>
    <ol className="path">{STEPS.map(([title, text]) => <li key={title}><h3 className="title">{title}</h3><p>{text}</p></li>)}</ol>
  </section>
);

const PROTECTIONS = [
  [Lock, "Nobody holds the keys", "The treasury belongs to the contract. It has no owner, and only an approved proposal can move funds or change a rule."],
  [Camera, "Votes from before the proposal", "Voting power is read one block earlier. Tokens bought or borrowed for a vote do not count in it."],
  [ShieldCheck, "A quorum that cannot be skipped", "A result counts only when enough votes took part, and never fewer than the minimum the DAO chose."],
  [Clock, "No surprise at the last minute", "A vote that turns the result shortly before the end extends the voting, so others can answer."],
  [Ban, "A guardian who can only stop", "A DAO may name an account that can cancel a harmful proposal. It can never start one or touch the funds."],
  [FileSearch, "Every call in plain words", "Before you vote you read what a proposal does, and whether it would work today."]
] as const;

const Protections = () => (
  <section className="band">
    <div className="heading"><h2>What protects a treasury</h2><p>These are rules of the contract. No website and no administrator can lift them.</p></div>
    <div className="ruled">{PROTECTIONS.map(([Icon, title, text]) => <div key={title} className="cell"><Icon size={26} strokeWidth={1.7} aria-hidden="true" /><h3 className="title">{title}</h3><p>{text}</p></div>)}</div>
    <div style={{ marginTop: 24 }}><NoAudit /></div>
  </section>
);
