/** Small parts used all over the site. */

import { copyToClipboard, shortAddress, useWallet } from "@xian-tech/web-kit";
import { AlertTriangle, Check, Copy, Info, Loader2, Wallet } from "lucide-react";
import { useEffect, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { format, type Amount } from "../lib/amount";
import { useToken } from "../lib/hooks";
import { explain } from "../lib/send";

export function Mark() {
  return (
    <svg viewBox="0 0 435 440" aria-hidden="true">
      <path d="M11 0L65.5 0L115 77.5L119.5 76L167 0L222.5 0L152.5 115L153.5 120.5L220.5 224L220.5 248.5L219 252.5L214 255.5L54.5 310.5L48.5 313.5L48 317.5L51.5 320L140.5 349L141.5 334L143 332.5L185.5 305.5L188.5 305L189.5 365L225.5 377.5L229.5 376.5L229.5 0L276 0L277 204L385 352.5L387.5 354L387.5 190.5L389 189L434.5 189.5L433.5 427.5L385 427.5L382.5 426L278 279L276.5 279L276.5 426L275 427.5L230 427.5L190 414.5L189 440L175.5 439.5L143.5 428L141.5 425L140.5 396.5L18 353.5L3 346.5L0 336L0 290L3.5 280.5L154 228.5L160.5 224.5L159 219.5L119 157L114.5 155.5L71 224L66 229.5L57 231.5L9.5 231L15.5 219L80.5 118L79 109.5Z" />
    </svg>
  );
}

export const Seal = ({ large = false }) => <span className={large ? "seal large" : "seal"}><Mark /></span>;

export function Spinner() {
  return <Loader2 size={18} className="spin" aria-hidden="true" />;
}

interface SendButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** True while this action waits for the wallet or the chain. */
  waiting: boolean;
}

/** A button whose action the wallet confirms. It offers to connect one when there is none. */
export function SendButton({ waiting, children, className = "button", disabled, ...rest }: SendButtonProps) {
  const { account } = useWallet();
  return (
    <button type="button" {...rest} className={className} disabled={disabled || waiting} aria-busy={waiting}>
      {waiting ? <><Spinner /> Check your wallet</> : account ? children : <><Wallet size={18} /> Connect wallet</>}
    </button>
  );
}

/** An account or contract, shortened. A click copies all of it. */
export function Account({ address }: { address: string }) {
  const { account } = useWallet();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const label = address.startsWith("con_") ? address : shortAddress(address);
  return (
    <button
      type="button"
      className="account"
      title={`${address} (click to copy)`}
      onClick={async () => setCopied(await copyToClipboard(address))}
    >
      {address === account ? <b>You</b> : label}
      {copied ? <Check size={14} aria-label="Copied" /> : <Copy size={12} aria-hidden="true" />}
    </button>
  );
}

/** An amount with the symbol of its token. */
export function Money({ amount, token }: { amount: Amount; token: string }) {
  const { data } = useToken(token);
  return <b className="number">{format(amount)} {data?.symbol ?? token}</b>;
}

export function Notice({ alert = false, children }: { alert?: boolean; children: ReactNode }) {
  return (
    <div className={alert ? "notice alert" : "notice"} role={alert ? "alert" : undefined}>
      {alert ? <AlertTriangle size={18} aria-hidden="true" /> : <Info size={18} aria-hidden="true" />}
      <div>{children}</div>
    </div>
  );
}

/** What everybody should know before they trust a DAO with money. */
export const NoAudit = () => (
  <Notice>
    No independent expert has audited these contracts. If they contain a mistake, only a vote of the network's validators can fix it.
  </Notice>
);

/** What stands where there is nothing to show. `page` when that is all the page says. */
export function Empty({ title, page = false, children, actions }: { title: string; page?: boolean; children?: ReactNode; actions?: ReactNode }) {
  const Heading = page ? "h1" : "h2";
  return (
    <div className="empty">
      <Heading className="title">{title}</Heading>
      {children && <p>{children}</p>}
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

/** Placeholder lines while something loads, and a way out when it does not. */
export function Loading({ error, retry, height = 88, rows = 3 }: {
  error?: Error | null; retry?: () => void; height?: number; rows?: number;
}) {
  if (error) {
    return (
      <Empty title="This did not load" actions={<button type="button" className="button compact" onClick={retry}>Try again</button>}>
        {explain(error)}
      </Empty>
    );
  }
  return (
    <div className="stack" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, row) => <div key={row} className="skeleton" style={{ height }} />)}
    </div>
  );
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  problem?: string | null;
  children: (ids: { id: string; "aria-describedby": string; "aria-invalid": boolean }) => ReactNode;
}

/** A label, its input and one line below that explains or corrects. */
export function Field({ label, hint, problem, children }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-describedby": `${id}-note`, "aria-invalid": Boolean(problem) })}
      {(problem || hint) && <span id={`${id}-note`} className={problem ? "problem" : "hint"}>{problem || hint}</span>}
    </div>
  );
}

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  problem?: string | null;
  /** Said once the person has left the field, so nobody is corrected while typing. */
  late?: boolean;
  unit?: ReactNode;
}

export function TextField({ label, value, onChange, hint, problem, late = true, unit, ...rest }: TextFieldProps) {
  const [left, setLeft] = useState(false);
  return (
    <Field label={label} hint={hint} problem={!late || (left && value) ? problem : null}>
      {(ids) => (
        <div className={unit ? "with-unit" : undefined}>
          <input
            className="input" type="text" autoComplete="off" {...rest} {...ids}
            value={value} onChange={(event) => onChange(event.target.value)} onBlur={() => setLeft(true)}
          />
          {unit && (typeof unit === "string" ? <span>{unit}</span> : unit)}
        </div>
      )}
    </Field>
  );
}

export const ConnectFirst = ({ children }: { children: ReactNode }) => {
  const { connect, connecting } = useWallet();
  return (
    <>
      <p className="muted">{children}</p>
      <button type="button" className="button compact wide" onClick={() => void connect()} disabled={connecting}>
        {connecting ? <Spinner /> : <Wallet size={18} />} {connecting ? "Connecting" : "Connect wallet"}
      </button>
    </>
  );
};

export const BackLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link className="back" to={to} viewTransition><span aria-hidden="true">←</span> {children}</Link>
);
