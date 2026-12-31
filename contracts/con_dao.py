"""One DAO: its treasury, its proposals and the votes on them.

The contract's own account is the treasury. An approved proposal makes this
contract call other contracts, or itself to change its own rules. Nobody else
can move its funds or change its rules.
"""

import time_checkpoints

DAY = 86400
MIN_VOTING_SECONDS = 300
MAX_PERIOD_SECONDS = 2592000
# How long an approved proposal can be executed once its delay is over.
EXECUTION_SECONDS = 1209600
MAX_ACTIONS = 10
MAX_OPEN_PROPOSALS = 5
MAX_PAGE = 50
VOTE_SCALE = 10**30
CHOICES = ("for", "against", "abstain")
SETTINGS = (
    "voting_seconds",
    "delay_seconds",
    "quorum_percent",
    "quorum_votes",
    "approval_percent",
    "proposal_votes",
    "early_close",
)

# name, purpose, link, power (contract), token (None when members have seats), book.
profile = Variable()
rules = Variable()
guardian = Variable()
proposal_count = Variable(default_value=0)

# The terms a proposal started with; later rule changes do not touch it.
proposals = Hash()
descriptions = Hash()
actions = Hash()
tally = Hash(default_value=0)
# The last vote that turned the result: {"height", "certain"}. A certain one ends the vote.
turns = Hash()
# {"status", "by", "at"} once executed or cancelled.
results = Hash()
ballots = Hash()
ballot_count = Hash(default_value=0)
voters = Hash()
open_proposals = Hash()

ProposedEvent = LogEvent(
    "Proposed", {"proposal_id": indexed(int), "proposer": indexed(str), "title": str}
)
VotedEvent = LogEvent(
    "Voted",
    {
        "proposal_id": indexed(int),
        "voter": indexed(str),
        "choice": indexed(str),
        "power": (int, decimal),
        "reason": str,
    },
)
ResultTurnedEvent = LogEvent("ResultTurned", {"proposal_id": indexed(int), "result": str})
ExecutedEvent = LogEvent("Executed", {"proposal_id": indexed(int), "by": indexed(str)})
CancelledEvent = LogEvent("Cancelled", {"proposal_id": indexed(int), "by": indexed(str)})
RulesChangedEvent = LogEvent("RulesChanged", {"rules": str})
GuardianChangedEvent = LogEvent("GuardianChanged", {"guardian": indexed(str)})
ProfileChangedEvent = LogEvent("ProfileChanged", {"name": str})


@construct
def seed(
    power_contract: str,
    name: str,
    settings: dict,
    purpose: str = "",
    link: str = "",
    token: str = None,
    seats: dict = None,
    guardian_account: str = None,
):
    assert (token is None) != (seats is None), "Choose either a token or seats."
    profile.set(
        {
            "power": power_contract,
            "token": token,
            "book": "seat-" + ctx.this if token is None else "lock-" + token,
        }
    )
    save_profile(name, purpose, link)
    save_rules(settings)
    save_guardian(guardian_account)
    if seats is not None:
        assert 0 < len(seats) <= 50, "Start with 1 to 50 members."
        for account in seats:
            power().set_seats(account=account, seats=seats[account])


def power():
    return importlib.import_module(profile.get()["power"])


def is_number(value):
    return isinstance(value, (int, decimal)) and not isinstance(value, bool)


def require_text(value, label: str, longest: int, required: bool = False):
    assert len(value) <= longest, label + " is too long."
    assert value.strip() or not required, label + " is required."


def require_seconds(value, shortest: int, label: str):
    assert isinstance(value, int) and not isinstance(value, bool), label + " must be whole seconds."
    assert shortest <= value <= MAX_PERIOD_SECONDS, label + " is outside its limits."


def require_range(value, lowest, highest, label: str):
    assert is_number(value) and lowest <= value <= highest, label + " is outside its limits."


def save_profile(name: str, purpose: str, link: str):
    require_text(name, "Name", 60, True)
    require_text(purpose, "Purpose", 500)
    require_text(link, "Link", 200)
    current = profile.get()
    current["name"] = name
    current["purpose"] = purpose
    current["link"] = link
    profile.set(current)


def save_rules(settings: dict):
    assert len(settings) == len(SETTINGS), "Name every rule exactly once."
    for key in SETTINGS:
        assert key in settings, "Missing rule: " + key
    require_seconds(settings["voting_seconds"], MIN_VOTING_SECONDS, "Voting period")
    require_seconds(settings["delay_seconds"], 0, "Execution delay")
    require_range(settings["quorum_percent"], 0, 100, "Quorum")
    require_range(settings["approval_percent"], 50, 100, "Approval")
    assert isinstance(settings["early_close"], bool), "early_close must be True or False."
    quorum_votes = settings["quorum_votes"]
    proposal_votes = settings["proposal_votes"]
    assert is_number(quorum_votes) and is_number(proposal_votes), "Votes must be numbers."
    if profile.get()["token"] is None:
        # Removing seats could otherwise leave a DAO that can never decide again.
        assert quorum_votes == 0 and proposal_votes == 0, "Seats have no minimum votes."
        assert settings["quorum_percent"] > 0, "Quorum must be positive."
    else:
        # Without a fixed minimum, the first account to lock a token could take over.
        assert quorum_votes > 0, "A token DAO needs a minimum number of votes."
        assert proposal_votes >= 0, "Votes cannot be negative."
    rules.set(settings)


def save_guardian(account: str):
    assert account is None or (
        0 < len(account) <= 64 and not account.strip("abcdefghijklmnopqrstuvwxyz0123456789_")
    ), "Guardian must be a lowercase address or contract name."
    guardian.set(account)


def require_self():
    assert ctx.caller == ctx.this, "Only an approved proposal can do this."


@export(typecheck=True)
def change_rules(settings: dict):
    """Change some or all rules. Open proposals keep the rules they started with."""
    require_self()
    updated = {**rules.get(), **settings}
    save_rules(updated)
    if profile.get()["token"] is not None:
        reachable = power().total_power(book=profile.get()["book"])
        assert updated["quorum_votes"] <= reachable and updated["proposal_votes"] <= reachable, (
            "Fewer votes than this are locked, so nothing could pass again."
        )
    RulesChangedEvent({"rules": str(updated)})


@export(typecheck=True)
def change_guardian(account: str = None):
    """Appoint an account that can cancel proposals before they run, or None for nobody."""
    require_self()
    save_guardian(account)
    GuardianChangedEvent({"guardian": account or ""})


@export(typecheck=True)
def change_profile(name: str, purpose: str = "", link: str = ""):
    require_self()
    save_profile(name, purpose, link)
    ProfileChangedEvent({"name": name})


def check_actions(items: list):
    assert len(items) <= MAX_ACTIONS, "A proposal holds at most 10 actions."
    for item in items:
        assert isinstance(item, dict) and len(item) == 3, (
            "An action names a contract, a function and kwargs."
        )
        contract = item.get("contract")
        function = item.get("function")
        assert isinstance(contract, str) and isinstance(function, str), (
            "An action names a contract, a function and kwargs."
        )
        assert isinstance(item.get("kwargs"), dict), "Action kwargs must be a dictionary."
        assert importlib.has_export(contract, function), (
            "There is no function " + contract + "." + function + "."
        )


def track_open_proposal(proposer: str, proposal_id: int):
    still_open = [n for n in (open_proposals[proposer] or []) if status_of(n) == "active"]
    assert len(still_open) < MAX_OPEN_PROPOSALS, "You already have 5 proposals open for votes."
    still_open.append(proposal_id)
    open_proposals[proposer] = still_open


def scaled_units(value):
    # Scale the integer and fractional parts separately to avoid decimal overflow.
    whole = int(value)
    return whole * VOTE_SCALE + int((value - whole) * VOTE_SCALE)


def required_votes(total, percentage):
    # Never discard a fraction of a unit from the minimum voters must reach.
    units = mul_div_ceil(scaled_units(total), scaled_units(percentage), 100 * VOTE_SCALE)
    return units / VOTE_SCALE


@export(typecheck=True)
def propose(title: str, description: str = "", calls: list = None) -> int:
    """Open a vote. Without calls, the proposal records a decision and does nothing else."""
    require_text(title, "Title", 120, True)
    require_text(description, "Description", 10000)
    if calls is None:
        calls = []
    check_actions(calls)

    proposer = ctx.caller
    book = profile.get()["book"]
    current = rules.get()
    # Power counts as it stood before this block, so nothing bought for this
    # proposal, or borrowed within a transaction, has a vote on it.
    snapshot = block_num - 1
    own = power().past_power(book=book, account=proposer, height=snapshot)
    assert own > 0 and own >= current["proposal_votes"], "You need more voting power to propose."
    total = power().past_total(book=book, height=snapshot)

    proposal_id = proposal_count.get() + 1
    track_open_proposal(proposer, proposal_id)
    proposal_count.set(proposal_id)
    proposals[proposal_id] = {
        "proposer": proposer,
        "title": title,
        "calls": len(calls),
        "height": time_checkpoints.request_anchor(),
        "created_at": now,
        "snapshot": snapshot,
        "total_power": total,
        "quorum": max(required_votes(total, current["quorum_percent"]), current["quorum_votes"]),
        "approval_percent": current["approval_percent"],
        "voting_seconds": current["voting_seconds"],
        "delay_seconds": current["delay_seconds"],
        "early_close": current["early_close"],
    }
    descriptions[proposal_id] = description
    actions[proposal_id] = calls
    ProposedEvent({"proposal_id": proposal_id, "proposer": proposer, "title": title})
    return proposal_id


def require_proposal(proposal_id: int):
    proposal = proposals[proposal_id]
    assert proposal is not None, "There is no such proposal."
    return proposal


def closing_time(proposal_id: int, proposal: dict):
    """When voting ends, or None in the proposal's first block, whose time may be stale.

    In the block of a turn this is the earliest end: the next block tells its time.
    """
    turn = turns[proposal_id]
    if turn is not None:
        turned = time_checkpoints.get_anchor(height=turn["height"])
        if turned is None:
            turned = now
        if turn["certain"]:
            return turned
    opened = time_checkpoints.get_anchor(height=proposal["height"])
    if opened is None:
        return None
    period = proposal["voting_seconds"]
    planned = opened + datetime.timedelta(seconds=period)
    if turn is None:
        return planned
    # A vote that turns the result shortly before the end leaves others time to
    # answer. That never makes voting last longer than twice the planned period.
    answered = turned + datetime.timedelta(seconds=min(DAY, period // 4))
    latest = opened + datetime.timedelta(seconds=2 * period)
    return max(planned, turned, min(answered, latest))


def is_approved(proposal: dict, votes: dict):
    decided = votes["for"] + votes["against"]
    return (
        votes["for"] > votes["against"]
        and votes["for"] >= required_votes(decided, proposal["approval_percent"])
        # Votes against do not help a proposal over its quorum.
        and votes["for"] + votes["abstain"] >= proposal["quorum"]
    )


def is_certain(proposal: dict, votes: dict):
    """Approved even if everyone who has not voted yet votes against."""
    rest = proposal["total_power"] - votes["for"] - votes["abstain"]
    return is_approved(proposal, {**votes, "against": rest})


def read_votes(proposal_id: int):
    return {choice: tally[proposal_id, choice] for choice in CHOICES}


def ready_time(proposal: dict, closes: Any):
    return closes + datetime.timedelta(seconds=proposal["delay_seconds"])


def status_of(proposal_id: int):
    result = results[proposal_id]
    if result is not None:
        return result["status"]
    proposal = proposals[proposal_id]
    closes = closing_time(proposal_id, proposal)
    if closes is None or now < closes:
        return "active"
    if not is_approved(proposal, read_votes(proposal_id)):
        return "defeated"
    if proposal["calls"] == 0:
        return "approved"
    ready = ready_time(proposal, closes)
    if now < ready:
        return "queued"
    if now < ready + datetime.timedelta(seconds=EXECUTION_SECONDS):
        return "ready"
    return "expired"


def record_turn(proposal_id: int, proposal: dict, before: dict, votes: dict):
    certain = proposal["early_close"] and is_certain(proposal, votes)
    passing = is_approved(proposal, votes)
    if passing == is_approved(proposal, before) and not certain:
        return
    # Like a proposal, a turn counts from the next block: this block's time can be old.
    turns[proposal_id] = {"height": time_checkpoints.request_anchor(), "certain": certain}
    result = "certain" if certain else "passing" if passing else "failing"
    ResultTurnedEvent({"proposal_id": proposal_id, "result": result})


@export(typecheck=True)
def vote(proposal_id: int, choice: str, reason: str = ""):
    """Vote once, with the power you held when the proposal was made."""
    assert choice in CHOICES, "Vote for, against or abstain."
    require_text(reason, "Reason", 250)  # An event field holds 1,024 bytes.
    proposal = require_proposal(proposal_id)
    assert status_of(proposal_id) == "active", "Voting is over."
    voter = ctx.caller
    assert ballots[proposal_id, voter] is None, "You have already voted."
    weight = power().past_power(
        book=profile.get()["book"], account=voter, height=proposal["snapshot"]
    )
    assert weight > 0, "You had no voting power when this proposal was made."

    before = read_votes(proposal_id)
    votes = {**before, choice: before[choice] + weight}
    tally[proposal_id, choice] = votes[choice]
    ballots[proposal_id, voter] = {"choice": choice, "power": weight, "reason": reason, "at": now}
    number = ballot_count[proposal_id] + 1
    ballot_count[proposal_id] = number
    voters[proposal_id, number] = voter
    VotedEvent(
        {
            "proposal_id": proposal_id,
            "voter": voter,
            "choice": choice,
            "power": weight,
            "reason": reason,
        }
    )
    record_turn(proposal_id, proposal, before, votes)


@export(typecheck=True)
def execute(proposal_id: int):
    """Carry out an approved proposal. Anyone may do this once the delay is over."""
    require_proposal(proposal_id)
    assert status_of(proposal_id) == "ready", "This proposal cannot be executed now."
    # Recorded first: a call that comes back here finds the proposal done.
    results[proposal_id] = {"status": "executed", "by": ctx.caller, "at": now}
    for item in actions[proposal_id]:
        importlib.call(item["contract"], item["function"], item["kwargs"])
    ExecutedEvent({"proposal_id": proposal_id, "by": ctx.caller})


def only_changes_guardian(proposal_id: int):
    calls = actions[proposal_id]
    return (
        len(calls) == 1
        and calls[0]["contract"] == ctx.this
        and calls[0]["function"] == "change_guardian"
    )


@export(typecheck=True)
def cancel(proposal_id: int):
    """The proposer can withdraw an open vote. The guardian can stop anything not yet executed."""
    proposal = require_proposal(proposal_id)
    status = status_of(proposal_id)
    caller = ctx.caller
    if caller == proposal["proposer"] and status == "active":
        allowed = True
    else:
        assert caller == guardian.get(), "Only the proposer or the guardian can cancel."
        assert not only_changes_guardian(proposal_id), "The guardian cannot stop its own replacement."
        allowed = status in ("active", "queued", "ready")
    assert allowed, "This proposal can no longer be cancelled."
    results[proposal_id] = {"status": "cancelled", "by": caller, "at": now}
    CancelledEvent({"proposal_id": proposal_id, "by": caller})


@export
def get_dao() -> dict:
    about = profile.get()
    return {
        **about,
        "rules": rules.get(),
        "guardian": guardian.get(),
        "proposals": proposal_count.get(),
        "total_power": power().total_power(book=about["book"]),
    }


def summarize(proposal_id: int):
    proposal = proposals[proposal_id]
    closes = closing_time(proposal_id, proposal)
    turn = turns[proposal_id]
    ready = None
    if closes is not None and (turn is None or turn["height"] < block_num):
        ready = ready_time(proposal, closes)
    return {
        **proposal,
        "id": proposal_id,
        "status": status_of(proposal_id),
        "votes": read_votes(proposal_id),
        "voters": ballot_count[proposal_id],
        "closes_at": closes,
        # Both are None while the end of voting can still move with the next block.
        "ready_at": ready,
        "expires_at": None
        if ready is None
        else ready + datetime.timedelta(seconds=EXECUTION_SECONDS),
        "result": results[proposal_id],
    }


@export(typecheck=True)
def get_proposal(proposal_id: int) -> dict:
    require_proposal(proposal_id)
    return {
        **summarize(proposal_id),
        "description": descriptions[proposal_id],
        "actions": actions[proposal_id],
    }


def require_page(offset: int, limit: int):
    assert offset >= 0 and 0 < limit <= MAX_PAGE, "Invalid page."


@export(typecheck=True)
def list_proposals(offset: int = 0, limit: int = 20) -> dict:
    """Newest first."""
    require_page(offset, limit)
    count = proposal_count.get()
    newest = count - offset
    return {
        "count": count,
        "items": [summarize(n) for n in range(newest, max(newest - limit, 0), -1)],
    }


@export(typecheck=True)
def list_ballots(proposal_id: int, offset: int = 0, limit: int = 50) -> dict:
    """In the order they were cast."""
    require_page(offset, limit)
    count = ballot_count[proposal_id]
    items = []
    for number in range(offset + 1, min(count, offset + limit) + 1):
        voter = voters[proposal_id, number]
        items.append({"voter": voter, **ballots[proposal_id, voter]})
    return {"count": count, "items": items}


@export(typecheck=True)
def get_voter(proposal_id: int, account: str) -> dict:
    """What an account did, or can do, in one vote."""
    proposal = require_proposal(proposal_id)
    return {
        "ballot": ballots[proposal_id, account],
        "power": power().past_power(
            book=profile.get()["book"], account=account, height=proposal["snapshot"]
        ),
    }
