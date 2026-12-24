import { Link } from "react-router-dom";

import { percent } from "../lib/amount";
import { useNow } from "../lib/hooks";
import { moment, standing, statusAt } from "../lib/proposal";
import type { Proposal } from "../lib/types";
import { StatusBadge, Tally } from "./votes";

export function ProposalRow({ contract, proposal, dao }: { contract: string; proposal: Proposal; dao?: string }) {
  const now = useNow();
  const status = statusAt(proposal, now);
  const { approval, hasQuorum } = standing(proposal);
  return (
    <Link className="proposal-row" to={`/dao/${contract}/proposals/${proposal.id}`} viewTransition>
      <div>
        <h3 className="title">{proposal.title}</h3>
        <div className="line">
          <StatusBadge status={status} />
          <span>{moment(proposal, status, now)}</span>
          <span>{dao ?? `No. ${proposal.id}`}</span>
        </div>
      </div>
      <div>
        <Tally proposal={proposal} />
        <div className="score">
          <span>{proposal.voters === 0 ? (status === "active" ? "No votes yet" : "No votes") : `${percent(approval)} for`}</span>
          <span>{hasQuorum ? "Quorum reached" : status === "active" ? "No quorum yet" : "No quorum"}</span>
        </div>
      </div>
    </Link>
  );
}

export function More({ more, busy }: { more?: () => void; busy: boolean }) {
  if (!more) return null;
  return <div className="actions" style={{ marginTop: 24 }}><button type="button" className="button ghost compact" onClick={more} disabled={busy}>{busy ? "Loading" : "Show more"}</button></div>;
}
