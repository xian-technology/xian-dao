import { useWallet } from "@xian-tech/web-kit";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { ActionView } from "../components/ActionView";
import { DraftEditor, KINDS } from "../components/DraftEditor";
import { BackLink, ConnectFirst, Field, Notice, SendButton, TextField } from "../components/parts";
import { compare, format } from "../lib/amount";
import { getClient } from "../lib/chain";
import { build, emptyDraft, type Draft, type DraftKind } from "../lib/draft";
import { useMember, useSend, useTitle, useUnit } from "../lib/hooks";
import { LIMITS } from "../lib/rules";
import { duration } from "../lib/time";
import type { Action, Dao } from "../lib/types";
import { useOpenedDao } from "./Dao";

interface Item { key: number; draft: Draft }

export default function NewProposal() {
  const dao = useOpenedDao();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { busy, run } = useSend();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [items, setItems] = useState<Item[]>(() => {
    const wanted = params.get("action");
    return wanted && wanted in KINDS ? [{ key: 0, draft: emptyDraft(wanted as DraftKind, dao) }] : [];
  });
  useTitle(`New proposal · ${dao.name}`);

  const kinds = (Object.keys(KINDS) as DraftKind[]).filter((kind) => kind !== "seats" || dao.token === null);
  const built = items.map(({ draft }) => build(dao, draft));
  const actions = built.flatMap((each) => ("action" in each ? [each.action] : []));
  const missing = [
    ...(title.trim() ? [] : ["Give it a title."]),
    ...built.flatMap((each, index) => ("problem" in each ? [`${KINDS[items[index]!.draft.kind]}: ${each.problem}`] : []))
  ];
  const add = (kind: DraftKind) => setItems([...items, { key: (items.at(-1)?.key ?? 0) + 1, draft: emptyDraft(kind, dao) }]);

  async function submit() {
    let id = 0;
    const sent = await run("propose", async (account) => {
      const client = getClient();
      const kwargs = { title: title.trim(), description: description.trim(), calls: actions };
      // The dry run says which number the proposal gets, unless someone is faster.
      id = Number(await client.call({ sender: account, contract: dao.contract, function: "propose", kwargs }));
      return [{ contract: dao.contract, function: "propose", kwargs }];
    }, "Your proposal is open for votes");
    if (sent) void navigate(`/dao/${dao.contract}/proposals/${id}`, { viewTransition: true });
  }

  return (
    <div className="band page">
      <BackLink to={`/dao/${dao.contract}`}>{dao.name}</BackLink>
      <h1 className="display">New proposal</h1>
      <div className="columns">
        <form onSubmit={(event) => event.preventDefault()}>
          <section className="form-section">
            <TextField label="Title" value={title} maxLength={LIMITS.title} onChange={setTitle} placeholder="What should happen, in one line" autoFocus />
            <Field label="Why (optional)" hint="Say what it costs, who does it and how members can check the result. Links starting with https:// work.">
              {(ids) => <textarea {...ids} rows={8} maxLength={LIMITS.description} value={description} onChange={(event) => setDescription(event.target.value)} />}
            </Field>
          </section>
          <section className="form-section">
            <header><h2>What it does</h2><p>These calls run in this order if the vote passes. If one fails, none of them happens. Leave this empty to record a decision only.</p></header>
            {items.map(({ key, draft }) => (
              <DraftEditor key={key} dao={dao} draft={draft}
                onChange={(next) => setItems((current) => current.map((item) => (item.key === key ? { key, draft: next } : item)))}
                onRemove={() => setItems((current) => current.filter((item) => item.key !== key))} />
            ))}
            {items.length < LIMITS.actions && (
              <div className="add-actions" role="group" aria-label="Add an action">
                {kinds.map((kind) => <button key={kind} type="button" className="button ghost compact" onClick={() => add(kind)}><Plus size={17} aria-hidden="true" /> {KINDS[kind]}</button>)}
              </div>
            )}
          </section>
        </form>
        <aside>
          <section className="panel stack">
            <h2 className="title">{title.trim() || "Your proposal"}</h2>
            {actions.length > 0
              ? <ul>{actions.map((action, index) => <ActionView key={index} dao={dao} action={action} check={false} />)}</ul>
              : <p className="muted">Records a decision. Nothing runs on the chain.</p>}
            <p className="small muted">
              Voting lasts {duration(dao.rules.votingSeconds)}.{" "}
              {actions.length > 0 && (dao.rules.delaySeconds ? `If it passes, it can run ${duration(dao.rules.delaySeconds)} later.` : "If it passes, it can run at once.")}
            </p>
            <Submit dao={dao} missing={missing} actions={actions} waiting={busy === "propose"} onSubmit={() => void submit()} />
          </section>
        </aside>
      </div>
    </div>
  );
}

function Submit({ dao, missing, waiting, onSubmit }: { dao: Dao; missing: string[]; actions: Action[]; waiting: boolean; onSubmit: () => void }) {
  const { account } = useWallet();
  const member = useMember(dao, account);
  const unit = useUnit(dao);
  if (!account) return <ConnectFirst>Connect a wallet to send it.</ConnectFirst>;
  const power = member.data?.power;
  const needed = dao.rules.proposalVotes;
  if (power !== undefined && (power === "0" || compare(power, needed) < 0)) {
    return (
      <Notice alert>
        {dao.token
          ? needed === "0" ? `You need votes to propose. Lock ${unit} on the page of the DAO first.` : `Proposing takes ${format(needed)} ${unit}. You have ${format(power)}. Lock more on the page of the DAO first.`
          : "Only members with a seat can propose."}
      </Notice>
    );
  }
  return (
    <>
      {missing.length > 0 && <ul className="small muted todo">{missing.map((each) => <li key={each}>{each}</li>)}</ul>}
      <SendButton className="button wide" waiting={waiting} disabled={missing.length > 0} onClick={onSubmit}>Open the vote</SendButton>
    </>
  );
}
