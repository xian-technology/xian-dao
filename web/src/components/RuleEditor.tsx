import { useState } from "react";

import { ruleProblems, type RuleFields } from "../lib/rules";
import { DAY, HOUR, MINUTE } from "../lib/time";
import { Field, TextField } from "./parts";

const UNITS = [{ size: DAY, label: "days" }, { size: HOUR, label: "hours" }, { size: MINUTE, label: "minutes" }];

/** A length of time as a number and a unit. */
function DurationField({ label, hint, problem, seconds, onChange }: {
  label: string; hint: string; problem?: string; seconds: number; onChange: (seconds: number) => void;
}) {
  const [unit, setUnit] = useState(() => (UNITS.find(({ size }) => seconds > 0 && seconds % size === 0) ?? UNITS[0]!).size);
  const [text, setText] = useState(String(seconds / unit));
  // A preset can change the value from outside.
  const [known, setKnown] = useState(seconds);
  if (known !== seconds) {
    const fitting = (UNITS.find(({ size }) => seconds > 0 && seconds % size === 0) ?? UNITS[0]!).size;
    setKnown(seconds);
    setUnit(fitting);
    setText(String(seconds / fitting));
  }
  const change = (value: string, size: number) => {
    setText(value);
    setUnit(size);
    const next = /^\d+(\.\d+)?$/.test(value) ? Math.round(Number(value) * size) : -1;
    setKnown(next);
    onChange(next);
  };
  return (
    <Field label={label} hint={hint} problem={problem}>
      {(ids) => (
        <div className="span">
          <input className="input" inputMode="decimal" autoComplete="off" {...ids} value={text} onChange={(event) => change(event.target.value, unit)} />
          <select aria-label={`Unit of ${label.toLowerCase()}`} value={unit} onChange={(event) => change(text, Number(event.target.value))}>
            {UNITS.map(({ size, label: name }) => <option key={size} value={size}>{name}</option>)}
          </select>
        </div>
      )}
    </Field>
  );
}

export function RuleEditor({ fields, onChange, seats, unit }: {
  fields: RuleFields; onChange: (fields: RuleFields) => void; seats: boolean; unit: string;
}) {
  const problems = ruleProblems(fields, seats);
  const set = (change: Partial<RuleFields>) => onChange({ ...fields, ...change });
  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="field-grid">
        <DurationField label="Voting lasts" hint="From 5 minutes to 30 days." problem={problems.votingSeconds} seconds={fields.votingSeconds} onChange={(votingSeconds) => set({ votingSeconds })} />
        <DurationField label="Wait before it can run" hint="Time to react to a result. Up to 30 days." problem={problems.delaySeconds} seconds={fields.delaySeconds} onChange={(delaySeconds) => set({ delaySeconds })} />
        <TextField label="Quorum" unit="% of votes" inputMode="decimal" late={false} value={fields.quorumPercent} onChange={(quorumPercent) => set({ quorumPercent })} problem={problems.quorumPercent} hint="How many of all votes have to take part." />
        <TextField label="Approval" unit="%" inputMode="decimal" late={false} value={fields.approvalPercent} onChange={(approvalPercent) => set({ approvalPercent })} problem={problems.approvalPercent} hint="50 means more than half are for it." />
        {!seats && <TextField label="Quorum, at least" unit={unit} inputMode="decimal" value={fields.quorumVotes} onChange={(quorumVotes) => set({ quorumVotes })} problem={problems.quorumVotes} hint="Protects the DAO while few tokens are locked." />}
        {!seats && <TextField label="Votes to make a proposal" unit={unit} inputMode="decimal" value={fields.proposalVotes} onChange={(proposalVotes) => set({ proposalVotes })} problem={problems.proposalVotes} hint="Keeps out spam. 0 lets every member propose." />}
      </div>
      <label className="check">
        <input type="checkbox" checked={fields.earlyClose} onChange={(event) => set({ earlyClose: event.target.checked })} />
        <span><b>End the vote once approval is certain</b><br /><span className="hint">When the votes still missing could not stop it. A certain defeat stays open.</span></span>
      </label>
    </div>
  );
}
