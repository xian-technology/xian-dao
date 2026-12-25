import { useWallet } from "@xian-tech/web-kit";
import { useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";

import { ActionView } from "../components/ActionView";
import { Account, BackLink, ConnectFirst, Empty, Loading, Notice, Seal, SendButton } from "../components/parts";
import { More } from "../components/ProposalRow";
import { ApprovalMeter, Legend, QuorumMeter, StatusBadge } from "../components/votes";
import { safeLink } from "../lib/address";
import { format, type Amount } from "../lib/amount";
import { useBallots, useNow, useProposal, useSend, useTitle, useUnit, useVoter } from "../lib/hooks";
import { CHOICES, onlyChangesGuardian, statusAt, timeline, verdict } from "../lib/proposal";
import { LIMITS } from "../lib/rules";
import { dateText } from "../lib/time";
import type { Action, Choice, Dao, ProposalDetail, Status } from "../lib/types";
import { useOpenedDao } from "./Dao";

const PASSED = new Set<Status>(["approved", "queued", "ready", "executed"]);

export default function ProposalPage() {
  const dao = useOpenedDao();
  const id = Number(useParams().id);
  const query = useProposal(dao.contract, id);
  const now = useNow();
  const unit = useUnit(dao);
  const { account } = useWallet();
  const voter = useVoter(dao.contract, id, account);
  useTitle(query.data?.title);

  const back = <BackLink to={`/dao/${dao.contract}`}>{dao.name}</BackLink>;
  if (!Number.isInteger(id) || id < 1 || id > dao.proposals + 1) {
    return <div className="band page">{back}<Empty page title="There is no such proposal" /></div>;
  }
  if (!query.data) return <div className="band page">{back}<Loading error={query.error} retry={() => void query.refetch()} height={120} /></div>;

  const proposal = query.data;
  const status = statusAt(proposal, now);
  const canVote = status === "active" && voter.data !== undefined && !voter.data.ballot && voter.data.power !== "0";
  return (
    <div className="band page">
      {back}
      <header className="proposal-head">
        <h1>{proposal.title}</h1>
        <div className="line">
          <StatusBadge status={status} needsYou={canVote} />
          <span>No. {proposal.id}</span>
          <span>by <Account address={proposal.proposer} /></span>
          {proposal.createdAt && <span>{dateText(proposal.createdAt)}</span>}
        </div>
      </header>
      <div className="columns">
        <div>
          <section className="verdict" aria-label="Result">
            {PASSED.has(status) && <Seal />}
            <h2>{verdict(proposal, status, now)}</h2>
            <ApprovalMeter proposal={proposal} />
            <QuorumMeter proposal={proposal} unit={unit} seats={dao.token === null} />
            <Legend proposal={proposal} unit={unit} />
          </section>
          <section className="section"><Timeline proposal={proposal} status={status} now={now} /></section>
          <section className="section">
            <h2>What it does</h2>
            {proposal.actions.length
              ? <ul>{proposal.actions.map((action, index) => <ActionView key={index} dao={dao} action={action} check={["active", "queued", "ready"].includes(status)} />)}</ul>
              : <p className="muted">It records a decision. Nothing runs on the chain.</p>}
          </section>
          {proposal.description && <section className="section prose"><h2>Why</h2><Prose text={proposal.description} /></section>}
          <Ballots dao={dao} proposal={proposal} />
        </div>
        <aside className="first">
          <VotePanel dao={dao} proposal={proposal} status={status} />
          <CancelPanel dao={dao} proposal={proposal} status={status} />
        </aside>
      </div>
    </div>
  );
}

function Timeline({ proposal, status, now }: { proposal: ProposalDetail; status: Status; now: number }) {
  const steps = timeline(proposal, status, now);
  return (
    <ol className="steps">
      {steps.map(({ label, at, progress }) => (
        <li key={label} className={progress > 0 ? "done" : undefined}>
          {progress > 0 && <i style={{ "--w": `${progress * 100}%` } as CSSProperties} aria-hidden="true" />}
          <b>{label}</b>{at ? dateText(at) : "After the next block"}
        </li>
      ))}
    </ol>
  );
}

/** Paragraphs and https links. Everything else stays plain text. */
function Prose({ text }: { text: string }) {
  return text.split(/\n{2,}/).map((paragraph, index) => (
    <p key={index}>
      {paragraph.split(/(https:\/\/[^\s<>"]*[^\s<>".,;:!?)])/).map((part, position) => {
        const link = position % 2 ? safeLink(part) : null;
        return link ? <a key={position} href={link} target="_blank" rel="noreferrer nofollow">{part}</a> : part;
      })}
    </p>
  ));
}

const call = (dao: Dao, proposal: ProposalDetail, name: string, kwargs: object = {}): Action[] =>
  [{ contract: dao.contract, function: name, kwargs: { proposal_id: proposal.id, ...kwargs } }];

function VotePanel({ dao, proposal, status }: { dao: Dao; proposal: ProposalDetail; status: Status }) {
  const { account } = useWallet();
  const { busy, run } = useSend();
  const voter = useVoter(dao.contract, proposal.id, account);
  const unit = useUnit(dao);

  if (status === "ready") {
    return (
      <section className="panel stack">
        <h2 className="title">Ready to execute</h2>
        <p className="muted">Members approved this and the wait is over. Anyone can run it now, with any account.</p>
        <SendButton className="button wide" waiting={busy === "execute"} onClick={() => void run("execute", call(dao, proposal, "execute"), "Executed")}>Execute proposal</SendButton>
      </section>
    );
  }
  const ballot = voter.data?.ballot;
  if (ballot) {
    return (
      <section className="panel stamped">
        <Seal />
        <div><b>{ballot.choice === "abstain" ? "You abstained" : `You voted ${ballot.choice}`}</b><p className="small muted">with {format(ballot.power)} {!dao.token && ballot.power === "1" ? "vote" : unit}</p></div>
      </section>
    );
  }
  if (status !== "active") return null;
  if (!account) return <section className="panel stack"><h2 className="title">Vote</h2><ConnectFirst>Connect a wallet to vote.</ConnectFirst></section>;
  if (!voter.data) return <section className="panel"><Loading error={voter.error} retry={() => void voter.refetch()} rows={3} height={48} /></section>;
  if (voter.data.power === "0") {
    return (
      <section className="panel stack">
        <h2 className="title">You cannot vote on this one</h2>
        <p className="muted">Votes count as they stood just before the proposal was made, and this account had none. {dao.token ? "Lock tokens now to have a say in the next proposal." : "Only members with a seat vote."}</p>
      </section>
    );
  }
  return <BallotForm dao={dao} proposal={proposal} power={voter.data.power} />;
}

/** The form for one vote. */
function BallotForm({ dao, proposal, power }: { dao: Dao; proposal: ProposalDetail; power: Amount }) {
  const { busy, run } = useSend();
  const unit = useUnit(dao);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [reason, setReason] = useState("");
  const tooLong = reason.length > LIMITS.reason;
  return (
    <section className="panel stack">
      <h2 className="title">{dao.token ? `Vote with ${format(power)} ${unit}` : `You have ${format(power)} ${power === "1" ? "vote" : "votes"}`}</h2>
      <fieldset className="choices" aria-label="Your vote">
        {CHOICES.map(({ id, label }) => (
          <label key={id} className={id}><input type="radio" name="choice" checked={choice === id} onChange={() => setChoice(id)} /><i aria-hidden="true" />{label}</label>
        ))}
      </fieldset>
      {choice && (
        <div className="field">
          <label htmlFor="reason">Reason (optional, public)</label>
          <textarea id="reason" rows={3} style={{ minHeight: 84 }} value={reason} onChange={(event) => setReason(event.target.value)} aria-invalid={tooLong} />
          {tooLong && <span className="problem">{reason.length - LIMITS.reason} characters too long.</span>}
        </div>
      )}
      <SendButton
        className="button wide" waiting={busy === "vote"} disabled={!choice || tooLong}
        onClick={() => void run("vote", call(dao, proposal, "vote", { choice, reason: reason.trim() }), "Your vote is counted")}
      >
        {choice === "abstain" ? "Abstain" : choice ? `Vote ${choice}` : "Choose first"}
      </SendButton>
      <p className="small muted">A vote is final. You cannot change it later.</p>
    </section>
  );
}

function CancelPanel({ dao, proposal, status }: { dao: Dao; proposal: ProposalDetail; status: Status }) {
  const { account } = useWallet();
  const { busy, run } = useSend();
  const [sure, setSure] = useState(false);
  const proposer = account === proposal.proposer && status === "active";
  const guardian = account !== null && account === dao.guardian && ["active", "queued", "ready"].includes(status) && !onlyChangesGuardian(dao, proposal.actions);
  if (!proposer && !guardian) return null;
  const cancel = () => run("cancel", call(dao, proposal, "cancel"), "Proposal cancelled");
  return (
    <section className="stack" style={{ padding: "4px 24px" }}>
      <p className="small muted">{proposer ? "You made this proposal and can withdraw it while voting is open." : "You are the guardian and can stop this proposal."}</p>
      {sure
        ? <><Notice alert>This ends the proposal for good.</Notice><SendButton className="button compact" waiting={busy === "cancel"} onClick={() => void cancel()}>Yes, cancel it</SendButton></>
        : <div><button type="button" className="text-button" onClick={() => setSure(true)}>Cancel proposal</button></div>}
    </section>
  );
}

function Ballots({ dao, proposal }: { dao: Dao; proposal: ProposalDetail }) {
  const ballots = useBallots(dao.contract, proposal.id);
  if (proposal.voters === 0) return null;
  return (
    <section className="section">
      <h2>{proposal.voters} {proposal.voters === 1 ? "account" : "accounts"} voted</h2>
      {!ballots.items ? <Loading error={ballots.error} retry={ballots.retry} rows={2} height={52} /> : (
        <ul className="ballots">
          {ballots.items.map(({ voter, choice, power, reason }) => (
            <li key={voter}>
              <span><Account address={voter} /><span className={`choice ${choice}`}><i aria-hidden="true" />{CHOICES.find(({ id }) => id === choice)!.label}</span></span>
              <span className="number">{format(power)}</span>
              {reason && <p>{reason}</p>}
            </li>
          ))}
        </ul>
      )}
      <More more={ballots.more} busy={ballots.loadingMore} />
    </section>
  );
}
