/** What the connected account can do with its votes: get, give back, hand over. */

import { useWallet } from "@xian-tech/web-kit";
import { useState } from "react";

import { parseAddress } from "../lib/address";
import { add, amountProblem, compare, encodeAmount, format, parseAmount, percent, share, type Amount } from "../lib/amount";
import { getAllowance } from "../lib/chain";
import { useBalance, useMember, useNow, useSend, useUnit, useUnlockSeconds } from "../lib/hooks";
import { duration, fromNow } from "../lib/time";
import type { Action, Dao, Member, Withdrawal } from "../lib/types";
import { Dialog } from "./Dialog";
import { Account, ConnectFirst, Loading, SendButton, TextField } from "./parts";

type Open = "lock" | "unlock" | "delegate" | null;

export function YourVotes({ dao }: { dao: Dao }) {
  const { account } = useWallet();
  const member = useMember(dao, account);
  const unit = useUnit(dao);
  const [open, setOpen] = useState<Open>(null);

  return (
    <section className="panel your-votes stack" aria-label="Your votes">
      <h2 className="title">Your votes</h2>
      {!account ? (
        <ConnectFirst>{dao.token ? "Connect a wallet to lock tokens, vote and make proposals." : "Connect a wallet to see whether you have a seat."}</ConnectFirst>
      ) : !member.data ? (
        <Loading error={member.error} retry={() => void member.refetch()} rows={2} height={48} />
      ) : (
        <>
          <Power dao={dao} member={member.data} unit={unit} />
          {member.data.withdrawal && <Waiting dao={dao} waiting={member.data.withdrawal} unit={unit} />}
          <div className="actions">
            {dao.token && <button type="button" className="button compact" onClick={() => setOpen("lock")}>Lock {unit}</button>}
            {dao.token && member.data.units !== "0" && <button type="button" className="button ghost compact" onClick={() => setOpen("unlock")}>Unlock</button>}
            {(member.data.units !== "0" || member.data.delegate !== account) && <button type="button" className="button ghost compact" onClick={() => setOpen("delegate")}>Delegate</button>}
          </div>
          {open === "lock" && <LockDialog dao={dao} token={dao.token!} account={account} own={member.data.delegate === account} unit={unit} onClose={() => setOpen(null)} />}
          {open === "unlock" && <UnlockDialog dao={dao} token={dao.token!} locked={member.data.units} unit={unit} onClose={() => setOpen(null)} />}
          {open === "delegate" && <DelegateDialog dao={dao} member={member.data} account={account} onClose={() => setOpen(null)} />}
        </>
      )}
    </section>
  );
}

function Power({ dao, member, unit }: { dao: Dao; member: Member; unit: string }) {
  const own = member.delegate === member.account;
  const received = add(member.power, own ? `-${member.units}` : "0");
  return (
    <div>
      <p className="big">{format(member.power)}<small>{member.power === "1" && !dao.token ? "vote" : unit}</small></p>
      <p className="muted small" style={{ marginTop: 6 }}>
        {member.power === "0"
          ? own || member.units === "0" ? (dao.token ? `Lock ${unit} to vote and to make proposals.` : "This account has no seat here.") : "Someone else votes for you."
          : `${percent(share(member.power, dao.totalPower))} of all votes`}
      </p>
      {(!own || received !== "0") && (
        <dl style={{ marginTop: 16 }}>
          <div className="pair"><dt>Your own</dt><dd>{format(member.units)}</dd></div>
          {received !== "0" && <div className="pair"><dt>Handed to you</dt><dd>{format(received)}</dd></div>}
          {!own && <div className="pair"><dt>Voting for you</dt><dd><Account address={member.delegate} /></dd></div>}
        </dl>
      )}
    </div>
  );
}

function Waiting({ dao, waiting, unit }: { dao: Dao; waiting: Withdrawal; unit: string }) {
  const { busy, run } = useSend();
  const now = useNow();
  const ready = waiting.availableAt !== null && now >= waiting.availableAt.getTime();
  const call = (name: string): Action[] => [{ contract: dao.power, function: name, kwargs: { token: dao.token } }];
  return (
    <div className="notice" style={{ display: "grid" }}>
      <p>
        <b>{format(waiting.amount)} {unit}</b>{" "}
        {ready ? "can be withdrawn." : waiting.availableAt ? `can be withdrawn ${fromNow(waiting.availableAt, now)}.` : "are being unlocked. The wait starts with the next block."}
      </p>
      <div className="actions">
        {ready && <SendButton className="button compact" waiting={busy === "withdraw"} onClick={() => void run("withdraw", call("withdraw"), `${format(waiting.amount)} ${unit} are back in your wallet`)}>Withdraw</SendButton>}
        <button type="button" className="text-button" disabled={busy !== null} onClick={() => void run("cancel", call("cancel_unlock"), "Locked again")}>
          {busy === "cancel" ? "Check your wallet" : "Lock again"}
        </button>
      </div>
    </div>
  );
}

/** An amount field with a button for everything there is. */
function AmountField({ value, onChange, available, unit, hint }: {
  value: string; onChange: (value: string) => void; available: Amount | undefined; unit: string; hint: string;
}) {
  return (
    <TextField
      label={`Amount in ${unit}`} inputMode="decimal" placeholder="0" value={value} onChange={onChange} hint={hint}
      problem={amountProblem(value, available)} autoFocus
      unit={available && available !== "0" ? <button type="button" onClick={() => onChange(available)}>All</button> : undefined}
    />
  );
}

function LockDialog({ dao, token, account, own, unit, onClose }: { dao: Dao; token: string; account: string; own: boolean; unit: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const { busy, run } = useSend();
  const balance = useBalance(token, account);
  const wait = useUnlockSeconds(dao.power);
  const amount = amountProblem(text, balance.data) ? null : parseAmount(text);
  const held = balance.data !== undefined ? `${format(balance.data)} in your wallet`
    : balance.error ? "The balance in your wallet is unknown" : "Reading your balance…";

  async function lock() {
    const done = await run("lock", async () => {
      const encoded = encodeAmount(amount!);
      const allowed = await getAllowance(token, account, dao.power);
      return [
        ...(compare(allowed, amount!) < 0 ? [{ contract: token, function: "approve", kwargs: { amount: encoded, to: dao.power } }] : []),
        { contract: dao.power, function: "lock", kwargs: { token, amount: encoded } }
      ];
    }, `${format(amount!)} ${unit} locked. ${own ? "You" : "Your delegate"} can vote on every new proposal.`);
    if (done) onClose();
  }
  return (
    <Dialog title={`Lock ${unit}`} onClose={onClose}>
      <p className="muted">One locked token is one vote. The tokens stay yours: the DAO cannot spend them.</p>
      <AmountField value={text} onChange={setText} available={balance.data} unit={unit} hint={held} />
      <ul className="stack small muted" style={{ gap: 6 }}>
        <li>These votes count in proposals made after this, not in votes that are open now.</li>
        {wait.data !== undefined && <li>To get the tokens back you wait {duration(wait.data)}.</li>}
        <li>Your wallet asks twice: once to allow the amount, once to lock it.</li>
      </ul>
      <SendButton className="button wide" waiting={busy !== null} disabled={!amount} onClick={() => void lock()}>Lock {amount && format(amount)} {unit}</SendButton>
    </Dialog>
  );
}

function UnlockDialog({ dao, token, locked, unit, onClose }: { dao: Dao; token: string; locked: Amount; unit: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const { busy, run } = useSend();
  const wait = useUnlockSeconds(dao.power);
  const amount = amountProblem(text, locked) ? null : parseAmount(text);
  async function unlock() {
    const call = { contract: dao.power, function: "unlock", kwargs: { token, amount: encodeAmount(amount!) } };
    if (await run("unlock", [call], `Unlocking ${format(amount!)} ${unit}`)) onClose();
  }
  return (
    <Dialog title={`Unlock ${unit}`} onClose={onClose}>
      <p className="muted">These votes end now. You can withdraw the tokens {wait.data ? `after ${duration(wait.data)}` : "shortly after"}. Tokens that already wait start over with them.</p>
      <AmountField value={text} onChange={setText} available={locked} unit={unit} hint={`${format(locked)} locked`} />
      <SendButton className="button wide" waiting={busy !== null} disabled={!amount} onClick={() => void unlock()}>Unlock {amount && format(amount)} {unit}</SendButton>
    </Dialog>
  );
}

function DelegateDialog({ dao, member, account, onClose }: { dao: Dao; member: Member; account: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const { busy, run } = useSend();
  const to = parseAddress(text);
  const problem = text && !to ? "Enter the full address of an account." : to === member.delegate ? "This account already votes for you." : null;
  const delegate = async (target: string, done: string) => {
    if (await run(target, [{ contract: dao.power, function: "delegate", kwargs: { book: dao.book, to: target } }], done)) onClose();
  };
  return (
    <Dialog title="Delegate your votes" onClose={onClose}>
      <p className="muted">Another account votes with your power from the next proposal on. It cannot touch your tokens, and you can take the votes back at any time.</p>
      {dao.token && <p className="muted small">This holds for every DAO that votes with the same locked tokens.</p>}
      <TextField label="Account that votes for you" value={text} onChange={setText} problem={problem} spellCheck={false} autoFocus />
      <SendButton className="button wide" waiting={busy === to && to !== null} disabled={!to || Boolean(problem)} onClick={() => void delegate(to!, "Votes delegated")}>Delegate</SendButton>
      {member.delegate !== account && (
        <button type="button" className="button ghost wide" disabled={busy !== null} onClick={() => void delegate(account, "You vote for yourself again")}>{busy === account ? "Check your wallet" : "Take my votes back"}</button>
      )}
    </Dialog>
  );
}
