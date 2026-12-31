from datetime import timedelta
from decimal import Decimal

import pytest
from conftest import (
    ALICE,
    BOB,
    CAROL,
    DAVE,
    DAY,
    HOUR,
    MALLORY,
    RULES,
    SEAT_RULES,
    Dao,
    lock,
    payment,
)


def balance(chain, account):
    return chain.call("con_token", "balance_of", address=account)


# From proposal to payment


def test_an_approved_payment_leaves_the_treasury(chain, token_dao):
    number = token_dao.propose(payment(120, DAVE), title="Pay Dave", description="For the logo.")
    token_dao.vote(number, for_=[ALICE], against=[CAROL])
    assert token_dao.status(number) == "active"
    chain.wait(3 * DAY)
    assert token_dao.status(number) == "queued"
    with pytest.raises(AssertionError, match="cannot be executed now"):
        token_dao.call("execute", proposal_id=number)
    chain.wait(DAY)
    assert token_dao.status(number) == "ready"
    token_dao.call("execute", MALLORY, proposal_id=number)

    assert balance(chain, DAVE) == 620
    assert balance(chain, token_dao.name) == 380
    shown = token_dao.get(number)
    assert shown["status"] == "executed"
    assert shown["result"]["by"] == MALLORY
    assert shown["votes"] == {"for": 300, "against": 100, "abstain": 0}
    assert shown["description"] == "For the logo."
    with pytest.raises(AssertionError, match="cannot be executed now"):
        token_dao.call("execute", proposal_id=number)


def test_all_actions_happen_or_none(chain, token_dao):
    number = token_dao.propose(payment(100, DAVE), payment(401, DAVE))
    token_dao.vote(number, for_=[ALICE])
    chain.wait(3 * DAY)
    chain.wait(DAY)
    with pytest.raises(AssertionError, match="Not enough balance"):
        token_dao.call("execute", proposal_id=number)
    assert balance(chain, DAVE) == 500
    chain.call("con_token", "transfer", DAVE, amount=1, to=token_dao.name)
    token_dao.call("execute", proposal_id=number)
    assert balance(chain, token_dao.name) == 0


def test_the_treasury_cannot_reach_locked_tokens(chain, token_dao):
    number = token_dao.propose(payment(501, DAVE))
    token_dao.vote(number, for_=[ALICE, BOB])
    chain.wait(3 * DAY)
    chain.wait(DAY)
    with pytest.raises(AssertionError, match="Not enough balance"):
        token_dao.call("execute", proposal_id=number)
    assert balance(chain, "con_dao_power") == 600


def test_a_decision_without_actions_is_final_when_voting_ends(chain, token_dao):
    number = token_dao.propose()
    token_dao.vote(number, for_=[ALICE])
    chain.wait(3 * DAY)
    assert token_dao.status(number) == "approved"


def test_an_approved_proposal_expires(chain, token_dao):
    number = token_dao.propose(payment(1, DAVE))
    token_dao.vote(number, for_=[ALICE])
    chain.wait(3 * DAY)
    chain.wait(15 * DAY - 1)
    assert token_dao.status(number) == "ready"
    chain.wait(1)
    assert token_dao.status(number) == "expired"
    with pytest.raises(AssertionError, match="cannot be executed now"):
        token_dao.call("execute", proposal_id=number)


def test_an_idle_chain_does_not_shorten_the_vote(chain, token_dao):
    number = token_dao.call("propose", title="After a quiet week")
    chain.wait(7 * DAY)
    assert token_dao.status(number) == "active"
    token_dao.vote(number, for_=[ALICE])
    chain.wait(3 * DAY - 1)
    assert token_dao.status(number) == "active"
    chain.wait(1)
    assert token_dao.status(number) == "approved"


# Counting


@pytest.mark.parametrize(
    ("votes", "result"),
    [
        ({"for_": [ALICE], "against": [BOB]}, "approved"),
        ({"for_": [BOB], "against": [ALICE]}, "defeated"),
        ({"for_": [BOB, CAROL], "against": [ALICE]}, "defeated"),  # A tie does not pass.
        ({"abstain": [ALICE]}, "defeated"),
        ({}, "defeated"),
        ({"for_": [CAROL]}, "defeated"),  # 100 of the 120 votes the quorum asks for.
        ({"for_": [CAROL], "against": [ALICE]}, "defeated"),
        ({"for_": [CAROL], "abstain": [BOB]}, "approved"),
    ],
)
def test_result(chain, token_dao, votes, result):
    number = token_dao.propose()
    token_dao.vote(number, **votes)
    chain.wait(3 * DAY)
    assert token_dao.status(number) == result


def test_half_of_an_odd_number_of_token_units_needs_the_extra_unit(chain):
    lock(chain, ALICE, 100)
    lock(chain, BOB, Decimal("100.000000000000000000000000000001"))
    dao = Dao(chain, token="con_token", settings={**RULES, "quorum_percent": 50})
    number = dao.propose()
    dao.vote(number, for_=[ALICE])
    chain.wait(3 * DAY)
    assert dao.status(number) == "defeated"
    assert dao.get(number)["quorum"] == Decimal("100.000000000000000000000000000001")
    number = dao.propose()
    dao.vote(number, for_=[BOB])
    chain.wait(3 * DAY)
    assert dao.status(number) == "approved"


@pytest.mark.parametrize("early_close", [True, False])
def test_approval_is_compared_without_rounding_down_the_threshold(chain, early_close):
    lock(chain, ALICE, Decimal("0.3"))
    lock(chain, BOB, Decimal("0.2"))
    rules = {
        **RULES,
        "proposal_votes": 0,
        "quorum_votes": Decimal("0.1"),
        "approval_percent": Decimal("60.000000000000000000000000000001"),
        "early_close": early_close,
    }
    dao = Dao(chain, token="con_token", settings=rules)
    number = dao.propose()
    dao.vote(number, for_=[ALICE], against=[BOB])
    chain.wait(3 * DAY)
    assert dao.status(number) == "defeated"
    exact = Dao(chain, "con_exact", token="con_token", settings={**rules, "approval_percent": 60})
    number = exact.propose()
    exact.vote(number, against=[BOB], for_=[ALICE])
    chain.wait(3 * DAY)
    assert exact.status(number) == "approved"


def test_large_token_votes_do_not_overflow_before_percentage_division(chain):
    amount = 10**60
    chain.client.set_var("con_token", "balances", [ALICE], amount)
    lock(chain, ALICE, amount)
    dao = Dao(chain, token="con_token", settings={**RULES, "quorum_percent": 100})
    number = dao.propose()
    assert dao.get(number)["quorum"] == amount
    dao.vote(number, for_=[ALICE])
    chain.wait(3 * DAY)
    assert dao.status(number) == "approved"


def test_votes_against_do_not_complete_the_quorum(chain, token_dao):
    lock(chain, DAVE, 50)
    chain.wait()
    number = token_dao.propose()  # The quorum is 20 % of 650.
    token_dao.vote(number, for_=[CAROL], against=[DAVE])
    chain.wait(3 * DAY)
    assert token_dao.status(number) == "defeated"


def test_a_higher_approval_is_met_exactly(chain):
    for account, amount in ((ALICE, 200), (BOB, 100), (CAROL, 1)):
        lock(chain, account, amount)
    rules = {**RULES, "approval_percent": 66, "quorum_percent": 0}
    dao = Dao(chain, token="con_token", settings=rules)
    number = dao.propose()
    dao.vote(number, for_=[ALICE], against=[BOB, CAROL])  # 66.4 %
    chain.wait(3 * DAY)
    assert dao.status(number) == "approved"
    strict = Dao(chain, "con_strict", token="con_token", settings={**rules, "approval_percent": 67})
    number = strict.propose()
    strict.vote(number, for_=[ALICE], against=[BOB])
    chain.wait(3 * DAY)
    assert strict.status(number) == "defeated"


def test_approval_counts_from_exactly_its_percentage(chain):
    for account, amount in ((ALICE, 75), (BOB, 25)):
        lock(chain, account, amount)
    rules = {**RULES, "approval_percent": 75, "quorum_votes": 1}
    dao = Dao(chain, token="con_token", settings=rules)
    number = dao.propose()
    dao.vote(number, for_=[ALICE], against=[BOB])
    chain.wait(3 * DAY)
    assert dao.status(number) == "approved"


def test_the_fixed_minimum_protects_a_young_dao(chain):
    dao = Dao(chain, token="con_token", settings=RULES)
    lock(chain, MALLORY_WITH_TOKENS := DAVE, 10)
    chain.wait()
    number = dao.propose(payment(1, DAVE), signer=MALLORY_WITH_TOKENS)
    dao.vote(number, for_=[MALLORY_WITH_TOKENS])
    chain.wait(3 * DAY)
    assert dao.status(number) == "defeated"


# Who can vote


def test_power_is_what_an_account_held_before_the_proposal(chain, token_dao):
    lock(chain, DAVE, 400)
    number = token_dao.propose()  # In the same block.
    with pytest.raises(AssertionError, match="no voting power"):
        token_dao.vote(number, for_=[DAVE])


def test_tokens_vote_once_even_when_they_move(chain, token_dao):
    number = token_dao.propose()
    token_dao.vote(number, for_=[BOB])
    chain.call("con_dao_power", "unlock", BOB, token="con_token", amount=200)
    chain.wait()
    chain.wait(HOUR)
    chain.call("con_dao_power", "withdraw", BOB, token="con_token")
    chain.call("con_token", "transfer", BOB, amount=200, to=MALLORY)
    lock(chain, MALLORY, 200)
    chain.wait()
    with pytest.raises(AssertionError, match="no voting power"):
        token_dao.vote(number, for_=[MALLORY])
    assert token_dao.get(number)["votes"]["for"] == 200


def test_a_vote_is_final_and_valid(chain, token_dao):
    number = token_dao.propose()
    token_dao.vote(number, for_=[ALICE])
    with pytest.raises(AssertionError, match="already voted"):
        token_dao.vote(number, against=[ALICE])
    with pytest.raises(AssertionError, match="for, against or abstain"):
        token_dao.vote(number, maybe=[BOB])
    with pytest.raises(AssertionError, match="Reason is too long"):
        token_dao.call("vote", BOB, proposal_id=number, choice="for", reason="x" * 251)
    with pytest.raises(AssertionError, match="no such proposal"):
        token_dao.vote(99, for_=[BOB])
    chain.wait(3 * DAY)
    with pytest.raises(AssertionError, match="Voting is over"):
        token_dao.vote(number, for_=[BOB])


def test_a_delegate_votes_for_others(chain, token_dao):
    chain.call("con_dao_power", "delegate", BOB, book="lock-con_token", to=CAROL)
    chain.wait()
    number = token_dao.propose()
    token_dao.vote(number, for_=[CAROL])
    assert token_dao.get(number)["votes"]["for"] == 300
    with pytest.raises(AssertionError, match="no voting power"):
        token_dao.vote(number, against=[BOB])


# Proposing


def test_proposing_needs_enough_power(chain, token_dao):
    lock(chain, DAVE, 9)
    chain.wait()
    for account in (DAVE, MALLORY):
        with pytest.raises(AssertionError, match="more voting power"):
            token_dao.propose(signer=account)
    lock(chain, DAVE, 1)
    chain.wait()
    assert token_dao.propose(signer=DAVE) == 1


def test_without_a_minimum_a_proposal_still_takes_a_vote(chain):
    lock(chain, ALICE, 1)
    dao = Dao(chain, token="con_token", settings={**RULES, "proposal_votes": 0})
    assert dao.propose(signer=ALICE) == 1
    with pytest.raises(AssertionError, match="more voting power"):
        dao.propose(signer=MALLORY)


def test_an_account_has_five_open_proposals_at_most(chain, token_dao):
    first = token_dao.propose()
    for _ in range(4):
        token_dao.propose()
    with pytest.raises(AssertionError, match="already have 5"):
        token_dao.propose()
    token_dao.propose(signer=BOB)
    token_dao.call("cancel", proposal_id=first)
    token_dao.propose()


@pytest.mark.parametrize(
    ("call", "message"),
    [
        ({"contract": "con_token", "function": "transfer"}, "names a contract"),
        ({"contract": "con_token", "function": 5, "kwargs": {}}, "names a contract"),
        ({"contract": "con_token", "function": "transfer", "kwargs": []}, "must be a dictionary"),
        ({"contract": "con_token", "function": "steal", "kwargs": {}}, "no function"),
        ("con_token.transfer", "names a contract"),
    ],
)
def test_malformed_actions_are_refused(token_dao, call, message):
    with pytest.raises(AssertionError, match=message):
        token_dao.propose(call)


def test_proposal_texts_and_action_count_are_limited(token_dao):
    with pytest.raises(AssertionError, match="Title is required"):
        token_dao.propose(title="  ")
    with pytest.raises(AssertionError, match="Title is too long"):
        token_dao.propose(title="x" * 121)
    with pytest.raises(AssertionError, match="Description is too long"):
        token_dao.propose(description="x" * 10001)
    with pytest.raises(AssertionError, match="at most 10"):
        token_dao.propose(*[payment(1, DAVE)] * 11)
    assert token_dao.propose(*[payment(1, DAVE)] * 10, title="x" * 120, description="x" * 10000)


# When voting ends


def test_a_late_turn_extends_the_vote_once_it_changes_the_result(chain, token_dao):
    number = token_dao.propose()
    token_dao.vote(number, for_=[BOB])
    planned = str(token_dao.get(number)["closes_at"])
    chain.wait(3 * DAY - HOUR)
    token_dao.vote(number, for_=[CAROL])  # Already ahead: no change.
    assert str(token_dao.get(number)["closes_at"]) == planned
    token_dao.vote(number, against=[ALICE])  # 300 to 300: now it fails.
    chain.wait(HOUR)
    assert token_dao.status(number) == "active"
    chain.wait(17 * HOUR - 1)  # A quarter of three days, counted from the late vote.
    assert token_dao.status(number) == "active"
    chain.wait(1)
    assert token_dao.status(number) == "defeated"


def test_only_a_vote_that_turns_the_result_says_so(chain, token_dao):
    number = token_dao.propose()

    def turn(account, choice):
        _, *others = chain.events(
            token_dao.name, "vote", account, proposal_id=number, choice=choice
        )
        return others

    assert turn(BOB, "for") == [("ResultTurned", {"proposal_id": number, "result": "passing"})]
    assert turn(CAROL, "for") == []
    assert turn(ALICE, "against") == [
        ("ResultTurned", {"proposal_id": number, "result": "failing"})
    ]


def test_extensions_end_at_twice_the_voting_period(chain):
    accounts = (ALICE, BOB, CAROL, DAVE)
    for account, amount in zip(accounts, (100, 200, 400, 800), strict=True):
        lock(chain, account, amount)
    rules = {**RULES, "voting_seconds": 400, "quorum_percent": 0}
    dao = Dao(chain, token="con_token", settings=rules)
    number = dao.propose()
    chain.wait(399)
    dao.vote(number, for_=[ALICE])  # Ends at 499.
    chain.wait(99)
    dao.vote(number, against=[BOB])  # 598
    chain.wait(99)
    dao.vote(number, for_=[CAROL])  # 697
    chain.wait(99)
    dao.vote(number, against=[DAVE])  # 796
    chain.wait(99)
    assert dao.status(number) == "active"
    chain.wait(1)
    assert dao.status(number) == "defeated"


def test_a_certain_result_closes_early_only_if_the_rules_say_so(chain, token_dao, seat_dao):
    number = seat_dao.propose()
    seat_dao.vote(number, for_=[ALICE, BOB])
    assert seat_dao.status(number) == "active"
    quick = Dao(
        chain,
        "con_quick",
        seats={ALICE: 1, BOB: 1, CAROL: 1},
        settings={**SEAT_RULES, "early_close": True},
    )
    number = quick.propose(payment(1, DAVE))
    quick.vote(number, for_=[ALICE])
    assert quick.status(number) == "active"
    quick.vote(number, for_=[BOB])
    assert quick.status(number) == "queued"
    with pytest.raises(AssertionError, match="Voting is over"):
        quick.vote(number, against=[CAROL])
    # Only an approval ends the vote early, not a defeat nobody can avert.
    number = quick.propose()
    quick.vote(number, against=[ALICE, BOB])
    assert quick.status(number) == "active"


# After a halt the first block still carries the old time. The gap shows in the block after it.
HALT = 5 * DAY


@pytest.mark.parametrize("calls", [0, 1])
def test_the_delay_is_waited_in_full_when_a_halt_hides_the_early_end(chain, calls):
    seats = {ALICE: 1, BOB: 1, CAROL: 1}
    dao = Dao(chain, seats=seats, settings={**SEAT_RULES, "early_close": True})
    number = dao.propose(*[dao.own("change_profile", name="New")] * calls)
    for account in (ALICE, BOB):
        dao.call("vote", account, proposal_id=number, choice="for")
    waiting = "queued" if calls else "approved"
    assert dao.status(number) == waiting
    with pytest.raises(AssertionError, match="Voting is over"):
        dao.call("vote", CAROL, proposal_id=number, choice="against")
    assert (dao.get(number)["ready_at"], dao.get(number)["expires_at"]) == (None, None)
    chain.wait(HALT)
    known = dao.get(number)
    resumed = chain.time
    assert str(known["closes_at"]) == str(resumed)
    assert str(known["ready_at"]) == str(resumed + timedelta(days=1))
    assert str(known["expires_at"]) == str(resumed + timedelta(days=15))
    if calls:
        chain.wait(DAY - 1)
        assert dao.status(number) == "queued"
        with pytest.raises(AssertionError, match="cannot be executed now"):
            dao.call("execute", proposal_id=number)
        chain.wait(1)
        dao.call("execute", proposal_id=number)


@pytest.mark.parametrize(
    ("halt", "left"),
    [
        (0, 18 * HOUR),  # A quarter of three days.
        (DAY, 18 * HOUR),
        (3 * DAY - 2 * HOUR, 3 * HOUR),  # Never longer than twice the planned time.
        (HALT, 0),  # Too late to answer, but the delay still starts now.
    ],
)
def test_a_late_turn_counts_from_when_others_can_see_it(chain, token_dao, halt, left):
    number = token_dao.propose(token_dao.own("change_profile", name="New"))
    chain.wait(3 * DAY - HOUR)
    token_dao.call("vote", proposal_id=number, choice="for")
    assert token_dao.status(number) == "active"
    assert token_dao.get(number)["ready_at"] is None
    chain.wait(halt)
    closes = chain.time + timedelta(seconds=left)
    assert str(token_dao.get(number)["closes_at"]) == str(closes)
    if left:
        chain.wait(left - 1)
        assert token_dao.status(number) == "active"
        chain.wait(1)
    assert token_dao.status(number) == "queued"
    chain.wait(DAY - 1)
    assert token_dao.status(number) == "queued"
    chain.wait(1)
    assert token_dao.status(number) == "ready"


@pytest.mark.parametrize("blocks", [0, 1])
def test_only_the_guardian_stops_what_a_vote_has_just_decided(chain, blocks):
    settings = {**SEAT_RULES, "early_close": True}
    dao = Dao(chain, seats={ALICE: 1, BOB: 1}, settings=settings, guardian=DAVE)
    number = dao.propose(dao.own("change_profile", name="New"))
    for account in (ALICE, BOB):
        dao.call("vote", account, proposal_id=number, choice="for")
    for _ in range(blocks):
        chain.wait(HALT)
    with pytest.raises(AssertionError, match="Only the proposer or the guardian"):
        dao.call("cancel", ALICE, proposal_id=number)
    dao.call("cancel", DAVE, proposal_id=number)
    assert dao.status(number) == "cancelled"


def test_an_early_turn_does_not_move_the_end(chain, token_dao):
    number = token_dao.propose()
    planned = str(token_dao.get(number)["closes_at"])
    token_dao.call("vote", proposal_id=number, choice="for")
    assert str(token_dao.get(number)["closes_at"]) == planned
    chain.wait()
    assert str(token_dao.get(number)["closes_at"]) == planned


def test_abstentions_leave_fewer_votes_to_fear(chain):
    members = {ALICE: 2, BOB: 1, CAROL: 2}
    dao = Dao(chain, seats=members, settings={**SEAT_RULES, "early_close": True})
    number = dao.propose()
    dao.vote(number, for_=[ALICE])  # Carol could still tie.
    assert dao.status(number) == "active"
    dao.vote(number, abstain=[BOB])
    assert dao.status(number) == "active"
    number = dao.propose()
    dao.vote(number, for_=[ALICE], abstain=[CAROL])  # Only one vote is left.
    assert dao.status(number) == "approved"


def test_a_missing_proposal_is_said_so(token_dao):
    for function, extra in (
        ("get_proposal", {}),
        ("vote", {"choice": "for"}),
        ("execute", {}),
        ("cancel", {}),
    ):
        with pytest.raises(AssertionError, match="There is no such proposal"):
            token_dao.call(function, proposal_id=9, **extra)


# Cancelling


def test_a_proposer_can_withdraw_only_an_open_vote(chain, token_dao):
    first, second = token_dao.propose(), token_dao.propose(payment(1, DAVE))
    with pytest.raises(AssertionError, match="Only the proposer or the guardian"):
        token_dao.call("cancel", BOB, proposal_id=first)
    token_dao.call("cancel", proposal_id=first)
    assert token_dao.status(first) == "cancelled"
    with pytest.raises(AssertionError, match="Voting is over"):
        token_dao.vote(first, for_=[BOB])
    token_dao.vote(second, for_=[ALICE])
    chain.wait(3 * DAY)
    with pytest.raises(AssertionError, match="Only the proposer or the guardian"):
        token_dao.call("cancel", proposal_id=second)


def test_the_guardian_can_stop_a_payment_but_not_its_replacement(chain):
    lock(chain, ALICE, 300)
    dao = Dao(chain, token="con_token", settings=RULES, guardian=DAVE)
    stopped = dao.propose(payment(1, MALLORY))
    replace = dao.propose(dao.own("change_guardian", account=BOB))
    dao.vote(stopped, for_=[ALICE])
    dao.vote(replace, for_=[ALICE])
    chain.wait(3 * DAY)
    chain.wait(DAY)
    dao.call("cancel", DAVE, proposal_id=stopped)
    assert dao.status(stopped) == "cancelled"
    with pytest.raises(AssertionError, match="can no longer be cancelled"):
        dao.call("cancel", DAVE, proposal_id=stopped)
    with pytest.raises(AssertionError, match="its own replacement"):
        dao.call("cancel", DAVE, proposal_id=replace)
    dao.call("execute", proposal_id=replace)
    assert dao.call("get_dao")["guardian"] == BOB


def test_the_guardian_can_stop_a_replacement_that_does_more(chain):
    lock(chain, ALICE, 300)
    dao = Dao(chain, token="con_token", settings=RULES, guardian=DAVE)
    other = Dao(chain, "con_other", token="con_token", settings=RULES)
    replace = dao.own("change_guardian", account=BOB)
    for calls in (
        [replace, payment(1, MALLORY)],
        [dao.own("change_profile", name="Mine")],
        [other.own("change_guardian", account=BOB)],
    ):
        number = dao.propose(*calls)
        dao.call("cancel", DAVE, proposal_id=number)
        assert dao.status(number) == "cancelled"


# The DAO changes itself


def test_only_the_dao_itself_changes_its_rules(token_dao):
    for function, arguments in (
        ("change_rules", {"settings": RULES}),
        ("change_guardian", {"account": MALLORY}),
        ("change_profile", {"name": "Mine"}),
    ):
        with pytest.raises(AssertionError, match="Only an approved proposal"):
            token_dao.call(function, **arguments)


def test_new_rules_apply_to_later_proposals_only(chain, token_dao):
    open_vote = token_dao.propose()
    token_dao.pass_and_execute(
        token_dao.own("change_rules", settings={"voting_seconds": 10 * DAY}),
        token_dao.own("change_profile", name="Society", purpose="Art", link="https://example.org"),
        token_dao.own("change_guardian", account=CAROL),
    )
    about = token_dao.call("get_dao")
    assert about["rules"] == {**RULES, "voting_seconds": 10 * DAY}
    assert (about["name"], about["purpose"], about["guardian"]) == ("Society", "Art", CAROL)
    assert about["token"] == "con_token"
    assert token_dao.get(open_vote)["voting_seconds"] == 3 * DAY
    assert token_dao.get(token_dao.propose())["voting_seconds"] == 10 * DAY


def test_a_dao_cannot_ask_for_more_votes_than_exist(chain, token_dao):
    for rule in ("quorum_votes", "proposal_votes"):
        with pytest.raises(AssertionError, match="nothing could pass again"):
            token_dao.pass_and_execute(token_dao.own("change_rules", settings={rule: 601}))


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"voting_seconds": 299}, "Voting period is outside"),
        ({"voting_seconds": 30 * DAY + 1}, "Voting period is outside"),
        ({"voting_seconds": True}, "whole seconds"),
        ({"voting_seconds": "300"}, "whole seconds"),
        ({"delay_seconds": -1}, "Execution delay is outside"),
        ({"quorum_percent": 101}, "Quorum is outside"),
        ({"approval_percent": 49}, "Approval is outside"),
        ({"approval_percent": "50"}, "Approval is outside"),
        ({"early_close": 1}, "early_close must be"),
        ({"quorum_votes": 0}, "minimum number of votes"),
        ({"quorum_votes": None}, "Votes must be numbers"),
        ({"proposal_votes": -1}, "cannot be negative"),
        ({"owner": ALICE}, "exactly once"),
    ],
)
def test_rules_have_limits(chain, change, message):
    with pytest.raises(AssertionError, match=message):
        Dao(chain, token="con_token", settings={**RULES, **change})


@pytest.mark.parametrize(
    "change",
    [
        {"voting_seconds": 300, "delay_seconds": 0, "quorum_percent": 0, "proposal_votes": 0},
        {
            "voting_seconds": 30 * DAY,
            "delay_seconds": 30 * DAY,
            "quorum_percent": 100,
            "approval_percent": 100,
        },
    ],
)
def test_rules_reach_their_limits(chain, change):
    dao = Dao(chain, token="con_token", settings={**RULES, **change})
    assert dao.call("get_dao")["rules"] == {**RULES, **change}


def test_a_dao_can_ask_for_every_vote_there_is(token_dao):
    everything = {"quorum_votes": 600, "proposal_votes": 600}
    token_dao.pass_and_execute(token_dao.own("change_rules", settings=everything))
    assert token_dao.call("get_dao")["rules"]["quorum_votes"] == 600


def test_every_rule_must_be_given(chain):
    rules = {**RULES, "owner": 1}
    del rules["early_close"]
    with pytest.raises(AssertionError, match="Missing rule: early_close"):
        Dao(chain, token="con_token", settings=rules)


def test_a_guardian_is_somebody_or_nobody(chain):
    for account in ("", "a" * 65):
        with pytest.raises(AssertionError, match="Guardian must be"):
            Dao(chain, token="con_token", settings=RULES, guardian=account)


# Seats


def test_members_with_seats_admit_and_remove_members(chain, seat_dao):
    def set_seats(account, seats):
        arguments = {"account": account, "seats": seats}
        return {"contract": "con_dao_power", "function": "set_seats", "kwargs": arguments}

    seat_dao.pass_and_execute(set_seats(DAVE, 2), set_seats(CAROL, 0))
    chain.wait()
    number = seat_dao.propose(signer=DAVE)
    with pytest.raises(AssertionError, match="no voting power"):
        seat_dao.vote(number, for_=[CAROL])
    seat_dao.vote(number, for_=[DAVE])
    assert seat_dao.get(number)["votes"]["for"] == 2
    assert seat_dao.call("get_dao")["total_power"] == 4


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"quorum_votes": 1}, "Seats have no minimum"),
        ({"proposal_votes": 1}, "Seats have no minimum"),
        ({"quorum_percent": 0}, "Quorum must be positive"),
    ],
)
def test_seat_rules_cannot_lock_the_dao(chain, change, message):
    with pytest.raises(AssertionError, match=message):
        Dao(chain, seats={ALICE: 1}, settings={**SEAT_RULES, **change})


# Reading


def test_pages_of_proposals_and_ballots(chain, token_dao):
    for title in ("One", "Two", "Three"):
        token_dao.propose(title=title)
    page = token_dao.call("list_proposals", limit=2)
    assert (page["count"], [item["title"] for item in page["items"]]) == (3, ["Three", "Two"])
    rest = token_dao.call("list_proposals", offset=2, limit=2)
    assert [item["title"] for item in rest["items"]] == ["One"]
    assert token_dao.call("list_proposals", offset=9)["items"] == []

    token_dao.call("vote", BOB, proposal_id=1, choice="against", reason="Too early")
    token_dao.call("vote", CAROL, proposal_id=2, choice="for", reason="🗳️" * 125)
    token_dao.vote(1, for_=[ALICE])
    ballots = token_dao.call("list_ballots", proposal_id=1)
    assert ballots["count"] == 2
    first = ballots["items"][0]
    assert (first["voter"], first["choice"], first["power"], first["reason"]) == (
        BOB,
        "against",
        200,
        "Too early",
    )
    assert len(token_dao.call("list_ballots", proposal_id=1, offset=1, limit=1)["items"]) == 1
    seen = token_dao.call("get_voter", proposal_id=1, account=CAROL)
    assert seen == {"ballot": None, "power": 100}
    assert token_dao.call("get_voter", proposal_id=1, account=ALICE)["ballot"]["choice"] == "for"
    for function, extra in (("list_proposals", {}), ("list_ballots", {"proposal_id": 1})):
        for offset, limit in ((-1, 1), (0, 0), (0, 51)):
            with pytest.raises(AssertionError, match="Invalid page"):
                token_dao.call(function, offset=offset, limit=limit, **extra)


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"name": " "}, "Name is required"),
        ({"name": "x" * 61}, "Name is too long"),
        ({"name": "Club", "purpose": "x" * 501}, "Purpose is too long"),
        ({"name": "Club", "link": "x" * 201}, "Link is too long"),
    ],
)
def test_the_profile_has_limits(token_dao, change, message):
    with pytest.raises(AssertionError, match=message):
        token_dao.pass_and_execute(token_dao.own("change_profile", **change))


def test_the_longest_profile_fits(token_dao):
    longest = {"name": "x" * 60, "purpose": "x" * 500, "link": "x" * 200}
    token_dao.pass_and_execute(token_dao.own("change_profile", **longest))
    assert token_dao.call("get_dao")["purpose"] == "x" * 500


# Events


def test_every_step_of_a_proposal_is_an_event(chain):
    lock(chain, ALICE, 300)
    dao = Dao(chain, token="con_token", settings={**RULES, "early_close": True}, guardian=DAVE)
    changes = [
        dao.own("change_rules", settings={"delay_seconds": 0}),
        dao.own("change_guardian"),
        dao.own("change_profile", name="Society"),
    ]
    assert chain.events(dao.name, "propose", title="Renew", calls=changes) == [
        ("Proposed", {"proposal_id": 1, "proposer": ALICE, "title": "Renew"})
    ]
    chain.wait()
    voted, turned = chain.events(dao.name, "vote", proposal_id=1, choice="for", reason="Yes")
    assert voted == (
        "Voted",
        {"proposal_id": 1, "voter": ALICE, "choice": "for", "power": 300, "reason": "Yes"},
    )
    assert turned == (
        "ResultTurned",
        {"proposal_id": 1, "result": "certain"},
    )
    chain.wait()
    chain.wait(DAY)
    rules, guardian, profile, executed = chain.events(dao.name, "execute", BOB, proposal_id=1)
    assert rules[0] == "RulesChanged" and "'delay_seconds': 0" in rules[1]["rules"]
    assert guardian == ("GuardianChanged", {"guardian": ""})
    assert profile == ("ProfileChanged", {"name": "Society"})
    assert executed == ("Executed", {"proposal_id": 1, "by": BOB})

    dao.propose(dao.own("change_guardian", account=CAROL))
    assert chain.events(dao.name, "cancel", proposal_id=2) == [
        ("Cancelled", {"proposal_id": 2, "by": ALICE})
    ]


def test_the_name_of_a_new_guardian_is_in_its_event(chain, token_dao):
    number = token_dao.propose(token_dao.own("change_guardian", account=CAROL))
    token_dao.vote(number, for_=[ALICE])
    chain.wait(3 * DAY)
    chain.wait(DAY)
    first, _ = chain.events(token_dao.name, "execute", proposal_id=number)
    assert first == ("GuardianChanged", {"guardian": CAROL})
