/** The form for one action of a proposal. */

import { X } from "lucide-react";
import { useEffect } from "react";

import { describe } from "../lib/actions";
import { isContractName, parseAddress } from "../lib/address";
import { compare, format, parseAmount } from "../lib/amount";
import { contractExists } from "../lib/chain";
import { build, type Argument, type Draft, type DraftKind } from "../lib/draft";
import { useFunctions, useHoldings, useRead, useSettled, useUnit } from "../lib/hooks";
import { LIMITS } from "../lib/rules";
import type { Dao } from "../lib/types";
import { TryOut } from "./ActionView";
import { Field, TextField } from "./parts";
import { RuleEditor } from "./RuleEditor";

export const KINDS: Record<DraftKind, string> = {
  pay: "Payment", rules: "Change rules", seats: "Change a seat", profile: "Change profile", guardian: "Change guardian", call: "Contract call"
};

interface EditorProps<Kind extends DraftKind> {
  dao: Dao;
  draft: Extract<Draft, { kind: Kind }>;
  onChange: (draft: Draft) => void;
}

export function DraftEditor({ dao, draft, onChange, onRemove }: {
  dao: Dao; draft: Draft; onChange: (draft: Draft) => void; onRemove: () => void;
}) {
  const built = build(dao, draft);
  const warning = "action" in built ? describe(dao, built.action).warning : undefined;
  return (
    <section className="draft" aria-label={KINDS[draft.kind]}>
      <header>
        <h3 className="title">{KINDS[draft.kind]}</h3>
        <button type="button" className="icon-button" onClick={onRemove} aria-label={`Remove ${KINDS[draft.kind].toLowerCase()}`}><X size={19} /></button>
      </header>
      <Fields dao={dao} draft={draft} onChange={onChange} />
      {warning && <p className="problem">{warning}</p>}
      {"action" in built && <TryOut dao={dao} action={built.action} />}
    </section>
  );
}

function Fields({ dao, draft, onChange }: { dao: Dao; draft: Draft; onChange: (draft: Draft) => void }) {
  const unit = useUnit(dao);
  switch (draft.kind) {
    case "pay": return <PaymentFields dao={dao} draft={draft} onChange={onChange} />;
    case "rules": return <RuleEditor fields={draft.fields} onChange={(fields) => onChange({ ...draft, fields })} seats={dao.token === null} unit={unit} />;
    case "seats": return (
      <div className="field-grid">
        <AddressField label="Member" value={draft.account} onChange={(account) => onChange({ ...draft, account })} />
        <TextField label="Votes" inputMode="numeric" value={draft.seats} onChange={(seats) => onChange({ ...draft, seats })} hint="0 removes the member." problem={/^\d{1,6}$/.test(draft.seats) ? null : "A whole number."} />
      </div>
    );
    case "guardian": return (
      <AddressField label="New guardian" value={draft.account} onChange={(account) => onChange({ ...draft, account })} hint="Can cancel proposals, nothing else. Leave empty to have none." />
    );
    case "profile": return <ProfileFields draft={draft} onChange={onChange} />;
    case "call": return <CallFields dao={dao} draft={draft} onChange={onChange} />;
  }
}

/** An account or contract. It says when a contract does not exist, since money sent there would be stuck. */
export function AddressField({ label, value, onChange, hint }: { label: string; value: string; onChange: (value: string) => void; hint?: string }) {
  const address = parseAddress(useSettled(value));
  const contract = address?.startsWith("con_") ? address : null;
  const exists = useRead(["exists", contract], () => contractExists(contract!), { enabled: contract !== null });
  const missing = exists.data === false;
  return (
    <TextField
      label={label} value={value} onChange={onChange} spellCheck={false} placeholder="Account address or con_name" hint={hint} late={!missing}
      problem={missing ? "There is no contract with this name." : value.trim() && !parseAddress(value) ? "Enter all 64 characters of the address, or a contract name." : null}
    />
  );
}

export function ProfileFields({ draft, onChange }: Omit<EditorProps<"profile">, "dao">) {
  return (
    <>
      <TextField label="Name" value={draft.name} maxLength={LIMITS.name} onChange={(name) => onChange({ ...draft, name })} />
      <Field label="Purpose" hint={`${draft.purpose.length} of ${LIMITS.purpose} characters`}>
        {(ids) => <textarea {...ids} rows={3} style={{ minHeight: 96 }} maxLength={LIMITS.purpose} value={draft.purpose} onChange={(event) => onChange({ ...draft, purpose: event.target.value })} />}
      </Field>
      <TextField label="Website (optional)" value={draft.link} maxLength={LIMITS.link} onChange={(link) => onChange({ ...draft, link })} placeholder="https://" inputMode="url" problem={draft.link && !draft.link.startsWith("https://") ? "Starts with https://." : null} />
    </>
  );
}

function PaymentFields({ dao, draft, onChange }: EditorProps<"pay">) {
  const { data } = useHoldings(dao);
  const items = data?.items.filter(({ balance, contract }) => balance !== "0" || contract === "currency") ?? [];
  const chosen = items.find(({ contract }) => contract === draft.token);
  const amount = parseAmount(draft.amount);
  const held = chosen?.balance;
  const hint = held === null ? "The treasury's balance is unknown"
    : held && amount && compare(amount, held) > 0 ? `The treasury holds only ${format(held)} today.`
    : held && `${format(held)} in the treasury`;
  return (
    <>
      <AddressField label="Pay to" value={draft.to} onChange={(to) => onChange({ ...draft, to })} />
      <div className="field-grid">
        <TextField label="Amount" inputMode="decimal" placeholder="0" value={draft.amount} onChange={(text) => onChange({ ...draft, amount: text })}
          problem={amount ? null : "An amount above 0, like 250 or 12.5."} hint={hint} />
        <Field label="Token">
          {(ids) => (
            <select {...ids} value={draft.token} onChange={(event) => onChange({ ...draft, token: event.target.value })}>
              {items.map(({ contract, symbol, name }) => <option key={contract} value={contract}>{name === symbol ? symbol : `${symbol} (${name})`}</option>)}
            </select>
          )}
        </Field>
      </div>
    </>
  );
}

const PLACEHOLDER: Record<string, string> = { int: "42", decimal: "1.5", bool: "True or False", dict: '{"key": 1}', list: '["a", "b"]' };

function CallFields({ dao, draft, onChange }: EditorProps<"call">) {
  const contract = useSettled(draft.contract.trim());
  const functions = useFunctions(contract || null);
  const names = functions.data?.map(({ name }) => name) ?? [];
  const missing = Boolean(contract) && (functions.isError || functions.data?.length === 0);

  useEffect(() => {
    if (draft.function && functions.data && !names.includes(draft.function)) onChange({ ...draft, function: "", arguments: [] });
  });

  function choose(name: string) {
    const method = functions.data?.find((each) => each.name === name);
    const args = method?.arguments.map((argument): Argument => ({ name: argument.name, type: argument.type ?? "Any", value: "", skip: false })) ?? [];
    onChange({ ...draft, function: name, arguments: args });
  }
  return (
    <>
      <p className="muted small">The DAO calls this function itself, with the rights of <code>{dao.contract}</code>. Voters see the exact call.</p>
      <div className="field-grid">
        <TextField label="Contract" value={draft.contract} spellCheck={false} placeholder="con_name" late={false}
          onChange={(text) => onChange({ kind: "call", contract: text, function: "", arguments: [] })}
          problem={missing ? "No contract with this name." : null}
          hint={isContractName(draft.contract) ? undefined : "Such as con_name or currency."} />
        <Field label="Function">
          {(ids) => (
            <select {...ids} value={draft.function} disabled={!names.length} onChange={(event) => choose(event.target.value)}>
              <option value="">Choose</option>
              {names.map((name) => <option key={name}>{name}</option>)}
            </select>
          )}
        </Field>
      </div>
      <ArgumentFields items={draft.arguments} onChange={(items) => onChange({ ...draft, arguments: items })} />
    </>
  );
}

function ArgumentFields({ items, onChange }: { items: Argument[]; onChange: (items: Argument[]) => void }) {
  const setArgument = (index: number, change: Partial<Argument>) =>
    onChange(items.map((each, position) => (position === index ? { ...each, ...change } : each)));
  return items.map((argument, index) => (
    <div key={argument.name} className="stack" style={{ gap: 6 }}>
      <TextField label={`${argument.name} (${argument.type})`} value={argument.value} disabled={argument.skip} spellCheck={false}
        placeholder={PLACEHOLDER[argument.type] ?? ""} onChange={(value) => setArgument(index, { value })} />
      <label className="check small"><input type="checkbox" checked={argument.skip} onChange={(event) => setArgument(index, { skip: event.target.checked })} /><span className="hint">Leave out and use the default of the contract</span></label>
    </div>
  ));
}
