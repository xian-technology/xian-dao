/** Votes, drawn: the small bar in lists and the two meters of a proposal. */

import type { CSSProperties } from "react";

import { format, percent, roundUp, share } from "../lib/amount";
import { totalVotes } from "../lib/chain";
import { CHOICES, STATUS_LABEL, standing } from "../lib/proposal";
import type { Proposal, Status } from "../lib/types";

const width = (ratio: number) => ({ "--w": `${ratio * 100}%` }) as CSSProperties;

export function StatusBadge({ status, needsYou = false }: { status: Status; needsYou?: boolean }) {
  return <span className={`status ${status}${needsYou ? " needs-you" : ""}`}>{needsYou ? "Your vote is missing" : STATUS_LABEL[status]}</span>;
}

/** All votes of a proposal as parts of one bar. */
export function Tally({ proposal }: { proposal: Proposal }) {
  const total = totalVotes(proposal);
  const words = CHOICES.map(({ id, label }) => `${label} ${percent(share(proposal.votes[id], total))}`).join(", ");
  return (
    <div className="tally" role="img" aria-label={total === "0" ? "No votes yet" : words}>
      {CHOICES.filter(({ id }) => proposal.votes[id] !== "0").sort((a) => (a.id === "against" ? 1 : 0)).map(({ id }) => (
        <i key={id} className={id} style={width(share(proposal.votes[id], total) * 0.98)} />
      ))}
    </div>
  );
}

/** For against against, with the line that approval has to pass. */
export function ApprovalMeter({ proposal }: { proposal: Proposal }) {
  const { approval, hasApproval } = standing(proposal);
  const decided = proposal.votes.for !== "0" || proposal.votes.against !== "0";
  const majority = proposal.approvalPercent === "50";
  return (
    <div className="meter">
      <header><span>Approval</span><b>{decided ? `${percent(approval)} for` : "No votes yet"}</b></header>
      <div className="track" role="img" aria-label={`${percent(approval)} for; needs ${majority ? "more than half" : `${proposal.approvalPercent}%`}`}>
        <div>
          {proposal.votes.for !== "0" && <i className="for" style={width(approval)} />}
          {proposal.votes.against !== "0" && <i className="against" />}
        </div>
        <span className="mark" style={{ "--at": `min(${proposal.approvalPercent}%, 100% - 2px)` } as CSSProperties} />
      </div>
      <footer>{hasApproval ? "Reached. " : ""}Needs {majority ? "more than half" : `at least ${proposal.approvalPercent}%`} of the votes for and against.</footer>
    </div>
  );
}

/** Votes for and abstentions against the quorum; the scale leaves room above it. */
export function QuorumMeter({ proposal, unit, seats }: { proposal: Proposal; unit: string; seats: boolean }) {
  const needed = seats ? roundUp(proposal.quorum) : proposal.quorum;
  const { present, hasQuorum } = standing(proposal);
  const reached = share(present, needed);
  const scale = Math.max(1.25, Math.min(share(proposal.totalPower, needed), Math.max(reached * 1.1, 1.25)));
  const part = (id: "for" | "abstain") => width(share(proposal.votes[id], needed) / scale);
  return (
    <div className="meter">
      <header><span>Quorum</span><b>{format(present)} of {format(needed)} needed</b></header>
      <div className="track" role="img" aria-label={`${format(present)} of ${format(needed)} ${unit} needed`}>
        <div>
          {proposal.votes.for !== "0" && <i className="for" style={part("for")} />}
          {proposal.votes.abstain !== "0" && <i className="abstain" style={part("abstain")} />}
        </div>
        <span className="mark" style={{ "--at": `${100 / scale}%` } as CSSProperties} />
      </div>
      <footer>{hasQuorum ? "Reached. " : ""}Votes for and abstentions count towards it.</footer>
    </div>
  );
}

export function Legend({ proposal, unit }: { proposal: Proposal; unit: string }) {
  return (
    <dl className="legend">
      {CHOICES.map(({ id, label }) => (
        <div key={id} className={id}><dt><i aria-hidden="true" />{label}</dt><dd title={`${proposal.votes[id]} ${unit}`}>{format(proposal.votes[id])}</dd></div>
      ))}
    </dl>
  );
}
