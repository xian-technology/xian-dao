"""Voting power for DAOs: locked tokens or assigned seats, recorded per block.

Power lives in books. The book "lock-<token>" counts tokens that accounts lock
here themselves; every DAO that votes with this token shares it. The book
"seat-<contract>" holds the seats that this contract hands out to its members.
A contract name holds no "-", so no contract can write into another's book.

This contract has no owner. Locked tokens only ever go back to who locked them.
"""

import time_checkpoints

MAX_UNLOCK_SECONDS = 2592000
MAX_PAGE = 100
MEMBER = "member"
TOTAL = "total"
EVERYONE = "all"

unlock_seconds = Variable()
# Tokens this contract owes to accounts, locked or waiting to be withdrawn.
held = Hash(default_value=0)
# What an account locked or was given: units[book, account].
units = Hash(default_value=0)
delegates = Hash()
# One pending withdrawal per token and account: {"amount", "height"}.
withdrawals = Hash()
# history[book, kind, holder, n] = {"height", "power"}, for n = 1..history_length.
history = Hash()
history_length = Hash(default_value=0)
member_count = Hash(default_value=0)
# members[book, n] for n = 1..member_count, and where each account stands (0: not a member).
members = Hash()
positions = Hash(default_value=0)

LockedEvent = LogEvent(
    "Locked",
    {"token": indexed(str), "account": indexed(str), "amount": (int, decimal)},
)
UnlockStartedEvent = LogEvent(
    "UnlockStarted",
    {"token": indexed(str), "account": indexed(str), "amount": (int, decimal)},
)
UnlockCancelledEvent = LogEvent(
    "UnlockCancelled",
    {"token": indexed(str), "account": indexed(str), "amount": (int, decimal)},
)
WithdrawnEvent = LogEvent(
    "Withdrawn",
    {"token": indexed(str), "account": indexed(str), "amount": (int, decimal)},
)
SeatsChangedEvent = LogEvent(
    "SeatsChanged",
    {"dao": indexed(str), "account": indexed(str), "seats": int},
)
DelegatedEvent = LogEvent(
    "Delegated",
    {"book": indexed(str), "account": indexed(str), "to": indexed(str)},
)


@construct
def seed(unlock_period_seconds: int = 259200):
    assert 0 <= unlock_period_seconds <= MAX_UNLOCK_SECONDS, "Unlock period must be 0 to 30 days."
    unlock_seconds.set(unlock_period_seconds)


def lock_book(token: str):
    return "lock-" + token


def require_account(account: str):
    assert 0 < len(account) <= 64 and not account.strip(
        "abcdefghijklmnopqrstuvwxyz0123456789_"
    ), "Account must be a lowercase address or contract name."


def add_power(book: str, kind: str, holder: str, change):
    """Append to a holder's history; one entry per block, so a block's last value counts."""
    length = history_length[book, kind, holder]
    power = change
    if length > 0:
        last = history[book, kind, holder, length]
        power += last["power"]
        if last["height"] == block_num:
            length -= 1
    history[book, kind, holder, length + 1] = {"height": block_num, "power": power}
    history_length[book, kind, holder] = length + 1


def power_at(book: str, kind: str, holder: str, height: int):
    """Power at the end of the block at this height."""
    high = history_length[book, kind, holder]
    if high == 0:
        return 0
    entry = history[book, kind, holder, high]
    if entry["height"] <= height:
        return entry["power"]
    low = 0
    power = 0
    # Entry `low` is at or before the height (0 stands for "no entry"), entry `high` is after it.
    while high - low > 1:
        middle = (low + high) // 2
        entry = history[book, kind, holder, middle]
        if entry["height"] <= height:
            low = middle
            power = entry["power"]
        else:
            high = middle
    return power


def latest_power(book: str, kind: str, holder: str):
    return power_at(book, kind, holder, block_num)


def add_member(book: str, account: str):
    number = member_count[book] + 1
    member_count[book] = number
    members[book, number] = account
    positions[book, account] = number


def remove_member(book: str, account: str):
    """The last member takes the free place, so the list has no gaps."""
    number = member_count[book]
    last = members[book, number]
    place = positions[book, account]
    members[book, place] = last
    positions[book, last] = place
    members[book, number] = None
    positions[book, account] = 0
    member_count[book] = number - 1


def change_units(book: str, account: str, change):
    before = units[book, account]
    after = before + change
    units[book, account] = after
    if before == 0:
        add_member(book, account)
    if after == 0:
        remove_member(book, account)
    add_power(book, MEMBER, delegates[book, account] or account, change)
    add_power(book, TOTAL, EVERYONE, change)


@export(typecheck=True)
def lock(token: str, amount: decimal):
    assert amount > 0, "Amount must be positive."
    account = ctx.caller
    contract = importlib.import_module(token)
    before = contract.balance_of(address=ctx.this)
    sender_before = contract.balance_of(address=account)
    contract.transfer_from(amount=amount, to=ctx.this, main_account=account)
    after = contract.balance_of(address=ctx.this)
    owed = held[token] + amount
    # Unsolicited tokens cannot cover the fee on somebody else's deposit.
    assert after - before >= amount and after >= owed, "The full amount did not arrive."
    assert sender_before - contract.balance_of(address=account) == amount, "Incorrect lock debit."
    held[token] = owed
    change_units(lock_book(token), account, amount)
    LockedEvent({"token": token, "account": account, "amount": amount})


@export(typecheck=True)
def unlock(token: str, amount: decimal):
    """Give up voting power now and start the wait for the tokens."""
    assert amount > 0, "Amount must be positive."
    account = ctx.caller
    book = lock_book(token)
    assert units[book, account] >= amount, "You have less than this locked."
    change_units(book, account, -amount)
    waiting = withdrawals[token, account]
    withdrawals[token, account] = {
        "amount": amount if waiting is None else waiting["amount"] + amount,
        # The clock starts at the first block after this one: this block's time
        # can be old when the chain was idle.
        "height": time_checkpoints.request_anchor(),
    }
    UnlockStartedEvent({"token": token, "account": account, "amount": amount})


@export(typecheck=True)
def cancel_unlock(token: str):
    """Lock the waiting tokens again."""
    account = ctx.caller
    waiting = withdrawals[token, account]
    assert waiting is not None, "Nothing is being unlocked."
    withdrawals[token, account] = None
    change_units(lock_book(token), account, waiting["amount"])
    UnlockCancelledEvent({"token": token, "account": account, "amount": waiting["amount"]})


def available_at(waiting):
    started = time_checkpoints.get_anchor(height=waiting["height"])
    if started is None:
        return None
    return started + datetime.timedelta(seconds=unlock_seconds.get())


@export(typecheck=True)
def withdraw(token: str):
    account = ctx.caller
    waiting = withdrawals[token, account]
    assert waiting is not None, "Nothing is being unlocked."
    ready = available_at(waiting)
    assert ready is not None and now >= ready, "The unlock period is not over."
    amount = waiting["amount"]
    withdrawals[token, account] = None
    held[token] -= amount
    # A token may have changed fees while the member waited. Neither this
    # member nor the remaining depositors should pay for a short withdrawal.
    contract = importlib.import_module(token)
    before = contract.balance_of(address=ctx.this)
    recipient_before = contract.balance_of(address=account)
    contract.transfer(amount=amount, to=account)
    assert before - contract.balance_of(address=ctx.this) == amount, "Incorrect withdrawal debit."
    assert contract.balance_of(address=account) - recipient_before == amount, "Incorrect withdrawal credit."
    WithdrawnEvent({"token": token, "account": account, "amount": amount})


@export(typecheck=True)
def set_seats(account: str, seats: int):
    """A contract sets how many votes one of its members has. Zero removes the member."""
    require_account(account)
    assert seats >= 0, "Seats cannot be negative."
    dao = ctx.caller
    book = "seat-" + dao
    change = seats - units[book, account]
    assert change != 0, "The account already has this many seats."
    change_units(book, account, change)
    assert latest_power(book, TOTAL, EVERYONE) > 0, "At least one seat must remain."
    SeatsChangedEvent({"dao": dao, "account": account, "seats": seats})


@export(typecheck=True)
def delegate(book: str, to: str):
    """Let another account vote with your power. Delegate to yourself to take it back."""
    require_account(to)
    account = ctx.caller
    before = delegates[book, account] or account
    assert to != before, "This account already votes for you."
    delegates[book, account] = None if to == account else to
    # Without own power the choice still holds for what the account gets later.
    amount = units[book, account]
    if amount > 0:
        add_power(book, MEMBER, before, -amount)
        add_power(book, MEMBER, to, amount)
    DelegatedEvent({"book": book, "account": account, "to": to})


def require_past(height: int):
    assert height < block_num, "Power is final only for past blocks."


@export(typecheck=True)
def past_power(book: str, account: str, height: int):
    require_past(height)
    return power_at(book, MEMBER, account, height)


@export(typecheck=True)
def past_total(book: str, height: int):
    require_past(height)
    return power_at(book, TOTAL, EVERYONE, height)


@export(typecheck=True)
def total_power(book: str):
    return latest_power(book, TOTAL, EVERYONE)


def describe(book: str, account: str):
    return {
        "account": account,
        "units": units[book, account],
        "power": latest_power(book, MEMBER, account),
        "delegate": delegates[book, account] or account,
    }


@export(typecheck=True)
def get_account(book: str, account: str) -> dict:
    result = describe(book, account)
    result["withdrawal"] = None
    if book.startswith("lock-"):
        waiting = withdrawals[book[5:], account]
        if waiting is not None:
            result["withdrawal"] = {"amount": waiting["amount"], "available_at": available_at(waiting)}
    return result


@export(typecheck=True)
def list_members(book: str, offset: int = 0, limit: int = 50) -> dict:
    """Everyone with locked tokens or seats, in no fixed order."""
    assert offset >= 0 and 0 < limit <= MAX_PAGE, "Invalid page."
    count = member_count[book]
    last = min(count, offset + limit)
    return {
        "count": count,
        "total": latest_power(book, TOTAL, EVERYONE),
        "items": [describe(book, members[book, n]) for n in range(offset + 1, last + 1)],
    }
