import { useWallet } from "@xian-tech/web-kit";
import { Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import { AddressField, ProfileFields } from "../components/DraftEditor";
import { NoAudit, Notice, SendButton, TextField } from "../components/parts";
import { RuleEditor } from "../components/RuleEditor";
import { contractName, isContractName } from "../lib/address";
import { FACTORY, contractExists, getSupply, getToken, isToken } from "../lib/chain";
import { creation, creationProblems, type CreateFields } from "../lib/create";
import { useRead, useSend, useSettled, useTitle } from "../lib/hooks";
import { PRESETS, explainRules, ruleProblems, ruleWarnings, suggestVotes, toRules } from "../lib/rules";
import type { Rules } from "../lib/types";

const START: CreateFields = {
  profile: { kind: "profile", name: "", purpose: "", link: "" },
  contract: null,
  voting: "token",
  token: "",
  seats: [{ account: "", votes: "1" }],
  rules: { ...PRESETS[0]!.rules, quorumVotes: "", proposalVotes: "" },
  guardian: ""
};

export default function Create() {
  useTitle("Create a DAO");
  const navigate = useNavigate();
  const { account } = useWallet();
  const { busy, run } = useSend();
  const [fields, setFields] = useState(START);
  const [preset, setPreset] = useState<string | null>(PRESETS[0]!.id);
  const [adjusting, setAdjusting] = useState(false);
  const set = (change: Partial<CreateFields>) => setFields((current) => ({ ...current, ...change }));

  const seats = fields.voting === "seats";
  const contract = fields.contract ?? contractName(fields.profile.name);
  const wanted = useSettled(contract);
  const taken = useRead(["exists", wanted], () => contractExists(wanted), { enabled: isContractName(wanted) });
  const token = useVotingToken(seats ? "" : fields.token);
  const suggested = suggestVotes(token.supply);
  // Until someone types them, the token minimums follow the supply of the chosen token.
  const rules = {
    ...fields.rules,
    quorumVotes: fields.rules.quorumVotes || suggested.quorumVotes,
    proposalVotes: fields.rules.proposalVotes || suggested.proposalVotes
  };
  const ready = { ...fields, contract, rules };
  const problems = creationProblems(ready, { taken: taken.data === true, tokenFound: token.symbol !== null });
  const unit = seats ? "votes" : token.symbol ?? "tokens";
  const rulesFit = Object.keys(ruleProblems(rules, seats)).length === 0;
  const final = toRules(rules, seats);

  async function create() {
    if (await run("create", [creation(FACTORY, ready)], `${fields.profile.name.trim()} is on the chain`)) {
      void navigate(`/dao/${contract}`, { viewTransition: true });
    }
  }

  return (
    <div className="band page">
      <h1 className="display">Create a DAO</h1>
      <div className="columns">
        <form onSubmit={(event) => event.preventDefault()}>
          <section className="form-section">
            <header><h2>What it is</h2></header>
            <ProfileFields draft={fields.profile} onChange={(draft) => set({ profile: draft as CreateFields["profile"] })} />
            <TextField
              label="Contract name" value={contract} spellCheck={false} onChange={(text) => set({ contract: text })}
              hint="The address of the DAO and its treasury. It stays the same for good." late={taken.data !== true}
              problem={taken.data ? "This name is taken." : contract && !isContractName(contract) ? "Starts with con_, then small letters, digits and _." : null}
            />
          </section>

          <section className="form-section">
            <header><h2>Who votes</h2><p>This cannot change later.</p></header>
            <div className="options" role="radiogroup" aria-label="Who votes">
              <label><input type="radio" name="voting" checked={!seats} onChange={() => set({ voting: "token" })} /><b>Token holders</b><span>Whoever locks the token votes, one vote per token. For open communities.</span></label>
              <label><input type="radio" name="voting" checked={seats} onChange={() => set({ voting: "seats" })} /><b>Named members</b><span>Each account on a list has a seat. For teams, councils and funds.</span></label>
            </div>
            {!seats ? (
              <TextField
                label="Token contract" value={fields.token} spellCheck={false} placeholder="currency or con_name" onChange={(text) => set({ token: text.trim() })} late={!token.missing}
                problem={token.missing ? "There is no token with this name." : null}
                hint={token.symbol ? `${token.name} (${token.symbol})` : "Use currency for XIAN, or the contract of your own token."}
              />
            ) : (
              <SeatFields seats={fields.seats} onChange={(list) => set({ seats: list })} />
            )}
          </section>

          <section className="form-section">
            <header><h2>How it decides</h2><p>Members can change these rules later, by vote.</p></header>
            <div className="options" role="radiogroup" aria-label="Starting point for the rules">
              {PRESETS.map(({ id, name, summary, rules: values }) => (
                <label key={id}><input type="radio" name="preset" checked={preset === id} onChange={() => { setPreset(id); set({ rules: { ...fields.rules, ...values } }); }} /><b>{name}</b><span>{summary}</span></label>
              ))}
            </div>
            {adjusting || (!seats && token.symbol && !token.supply)
              ? <RuleEditor fields={rules} seats={seats} unit={unit} onChange={(next) => { setPreset(null); set({ rules: next }); }} />
              : <div><button type="button" className="text-button" onClick={() => setAdjusting(true)}>Adjust the rules</button></div>}
            {rulesFit && ruleWarnings(final, token.supply).map((warning) => <Notice key={warning}>{warning}</Notice>)}
          </section>

          <section className="form-section">
            <header><h2>Guardian (optional)</h2><p>An account that can cancel a harmful proposal before it runs. It cannot start one, vote for others or touch the funds. Members can replace it by vote.</p></header>
            <AddressField label="Guardian account" value={fields.guardian} onChange={(guardian) => set({ guardian })} />
          </section>
        </form>
        <aside>
          <Summary fields={ready} rules={rulesFit ? final : null} symbol={token.symbol} problems={problems}>
            <NoAudit />
            <SendButton className="button wide" waiting={busy === "create"} disabled={account !== null && problems.length > 0} onClick={() => (account ? void create() : void run("connect", [], "Wallet connected"))}>Create the DAO</SendButton>
          </Summary>
        </aside>
      </div>
    </div>
  );
}

type Seats = CreateFields["seats"];

/** The accounts that get a seat, with their votes. */
function SeatFields({ seats, onChange }: { seats: Seats; onChange: (seats: Seats) => void }) {
  const { account } = useWallet();
  const setSeat = (index: number, change: Partial<Seats[number]>) =>
    onChange(seats.map((seat, position) => (position === index ? { ...seat, ...change } : seat)));
  return (
    <div className="stack">
      {seats.map((seat, index) => (
        <div key={index} className="seat-row">
          <AddressField label={`Member ${index + 1}`} value={seat.account} onChange={(text) => setSeat(index, { account: text })} />
          <TextField label="Votes" inputMode="numeric" value={seat.votes} onChange={(votes) => setSeat(index, { votes })} problem={/^[1-9]\d{0,5}$/.test(seat.votes) ? null : "1 or more."} />
          <button type="button" className="icon-button" style={{ marginTop: 31 }} disabled={seats.length === 1} aria-label={`Remove member ${index + 1}`} onClick={() => onChange(seats.filter((_, position) => position !== index))}><X size={18} /></button>
        </div>
      ))}
      <div className="actions">
        <button type="button" className="button ghost compact" disabled={seats.length >= 50} onClick={() => onChange([...seats, { account: "", votes: "1" }])}><Plus size={17} aria-hidden="true" /> Member</button>
        {account && !seats.some((seat) => seat.account === account) && (
          <button type="button" className="button ghost compact" onClick={() => onChange([{ account, votes: "1" }, ...seats.filter((seat) => seat.account)])}>Add my account</button>
        )}
      </div>
    </div>
  );
}

/** The DAO as it will be, in words, and what is still missing. `rules` is null while they do not fit. */
function Summary({ fields: { profile, seats, voting }, rules, symbol, problems, children }: {
  fields: CreateFields; rules: Rules | null; symbol: string | null; problems: string[]; children: ReactNode;
}) {
  const bySeats = voting === "seats";
  const voters = seats.length === 1 ? "1 member has a seat." : `${seats.length} members have seats.`;
  return (
    <section className="panel stack summary">
      <h2 className="title">{profile.name.trim() || "Your DAO"}</h2>
      {rules
        ? <ul>
            <li>{bySeats ? voters : `One locked ${symbol ?? "token"} is one vote.`}</li>
            {explainRules(rules, bySeats ? "votes" : symbol ?? "tokens").map((rule) => <li key={rule}>{rule}</li>)}
          </ul>
        : <p className="muted">{bySeats || symbol ? "Correct the rules to see them here in words." : "Choose a token to see the rules here in words."}</p>}
      {problems.length > 0 && <div className="small muted"><b>To do</b><ul className="todo">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div>}
      {children}
      <p className="small muted">One transaction. The DAO belongs to its members from then on, not to you.</p>
    </section>
  );
}

/** The token typed into the form: its symbol and supply once it is known to be one. */
function useVotingToken(typed: string) {
  const contract = useSettled(typed);
  const found = useRead(["votingToken", contract], async () => {
    if (!(await isToken(contract))) return null;
    const [about, supply] = await Promise.all([getToken(contract), getSupply(contract)]);
    return { ...about, supply };
  }, { enabled: contract !== "" });
  const current = contract === typed ? found.data : undefined;
  return { missing: current === null, name: current?.name ?? null, symbol: current?.symbol ?? null, supply: current?.supply ?? null };
}
