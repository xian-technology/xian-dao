import { AlertTriangle, ArrowUpRight, CheckCircle2, Coins, FileText, KeyRound, Scale, ShieldCheck, Users } from "lucide-react";

import { describe, showValue, type Description } from "../lib/actions";
import { tryAction } from "../lib/chain";
import { useRead } from "../lib/hooks";
import { explain } from "../lib/send";
import type { Action, Dao } from "../lib/types";
import { Account, Money } from "./parts";

const ICONS: Record<Description["kind"], typeof Coins> = {
  pay: Coins, rules: Scale, guardian: ShieldCheck, profile: FileText, seats: Users, allow: KeyRound, call: ArrowUpRight
};

/** What one call of a proposal does, in words, with the exact call one click away. */
export function ActionView({ dao, action, check }: { dao: Dao; action: Action; check: boolean }) {
  const { kind, parts, warning } = describe(dao, action);
  const Icon = ICONS[kind];
  return (
    <li className="action">
      <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
      <div>
        <p className="says">
          {parts.map((part, index) => typeof part === "string"
            ? part
            : "account" in part ? <Account key={index} address={part.account} /> : <Money key={index} {...part} />)}
        </p>
        {warning && <p className="problem" style={{ marginTop: 6 }}>{warning}</p>}
        <details>
          <summary>Exact call</summary>
          <pre>{`${action.contract}.${action.function}(\n${Object.entries(action.kwargs).map(([name, value]) => `  ${name} = ${showValue(value)}`).join("\n")}\n)`}</pre>
        </details>
      </div>
      {check && <TryOut dao={dao} action={action} />}
    </li>
  );
}

/** Runs the call without sending it, so voters know whether it would work. */
export function TryOut({ dao, action }: { dao: Dao; action: Action }) {
  const key = JSON.stringify(action, (_, value: unknown) => (typeof value === "bigint" ? String(value) : value));
  const { data, isSuccess } = useRead(["try", dao.contract, key], () => tryAction(dao, action), { staleTime: 30_000 });
  if (!isSuccess) return null;
  return data === null
    ? <span className="checked good"><CheckCircle2 size={17} aria-hidden="true" /> Would work today</span>
    : <span className="checked bad"><AlertTriangle size={17} aria-hidden="true" /> Would fail today: {explain(data)}</span>;
}
