import pytest
from conftest import ALICE, BOB, CAROL, HOUR, MALLORY, TOKEN, UNLOCK_SECONDS, lock

BOOK = "lock-con_token"


def power(chain, account, book=BOOK):
    return chain.call("con_dao_power", "get_account", book=book, account=account)["power"]


def past(chain, account, height):
    return chain.call("con_dao_power", "past_power", book=BOOK, account=account, height=height)


def balance(chain, account):
    return chain.call("con_token", "balance_of", address=account)


def test_locked_tokens_are_voting_power(chain):
    lock(chain, ALICE, 40)
    lock(chain, BOB, 60)
    assert power(chain, ALICE) == 40
    assert balance(chain, ALICE) == 960
    assert balance(chain, "con_dao_power") == 100
    assert chain.call("con_dao_power", "total_power", book=BOOK) == 100


@pytest.mark.parametrize("amount", [0, -5])
def test_amounts_must_be_positive(chain, amount):
    for function in ("lock", "unlock"):
        with pytest.raises(AssertionError, match="must be positive"):
            chain.call("con_dao_power", function, token="con_token", amount=amount)


def test_history_answers_for_every_past_block(chain):
    expected = {}
    for amount in (10, 5, 7, 1, 9, 3):
        lock(chain, ALICE, amount)
        expected[chain.height] = power(chain, ALICE)
        chain.wait()
        expected[chain.height] = power(chain, ALICE)
        chain.wait()
    assert past(chain, ALICE, 0) == 0
    for height, value in expected.items():
        assert past(chain, ALICE, height) == value


def test_only_the_last_value_of_a_block_counts(chain):
    lock(chain, ALICE, 10)
    chain.call("con_dao_power", "unlock", token="con_token", amount=4)
    lock(chain, ALICE, 1)
    height = chain.height
    chain.wait()
    assert past(chain, ALICE, height) == 7


def test_power_of_the_current_block_is_not_final(chain):
    for function, extra in (("past_power", {"account": ALICE}), ("past_total", {})):
        with pytest.raises(AssertionError, match="past blocks"):
            chain.call("con_dao_power", function, book=BOOK, height=chain.height, **extra)


def test_unlocking_takes_power_now_and_pays_after_the_wait(chain):
    lock(chain, ALICE, 40)
    chain.wait()
    chain.call("con_dao_power", "unlock", token="con_token", amount=15)
    assert power(chain, ALICE) == 25
    with pytest.raises(AssertionError, match="unlock period"):
        chain.call("con_dao_power", "withdraw", token="con_token")
    chain.wait(30 * HOUR)  # The clock starts only here: the chain may have been idle.
    chain.wait(UNLOCK_SECONDS - 1)
    with pytest.raises(AssertionError, match="unlock period"):
        chain.call("con_dao_power", "withdraw", token="con_token")
    chain.wait(1)
    chain.call("con_dao_power", "withdraw", token="con_token")
    assert balance(chain, ALICE) == 975
    with pytest.raises(AssertionError, match="Nothing is being unlocked"):
        chain.call("con_dao_power", "withdraw", token="con_token")


def test_a_second_unlock_joins_the_first_and_restarts_the_wait(chain):
    lock(chain, ALICE, 40)
    chain.call("con_dao_power", "unlock", token="con_token", amount=10)
    chain.wait(UNLOCK_SECONDS)
    chain.call("con_dao_power", "unlock", token="con_token", amount=5)
    chain.wait()
    with pytest.raises(AssertionError, match="unlock period"):
        chain.call("con_dao_power", "withdraw", token="con_token")
    chain.wait(UNLOCK_SECONDS)
    chain.call("con_dao_power", "withdraw", token="con_token")
    assert balance(chain, ALICE) == 975


def test_an_unlock_can_be_cancelled(chain):
    lock(chain, ALICE, 40)
    chain.call("con_dao_power", "unlock", token="con_token", amount=40)
    chain.call("con_dao_power", "cancel_unlock", token="con_token")
    assert power(chain, ALICE) == 40
    for function in ("withdraw", "cancel_unlock"):
        with pytest.raises(AssertionError, match="Nothing is being unlocked"):
            chain.call("con_dao_power", function, token="con_token")


def test_nobody_can_unlock_more_than_they_locked(chain):
    lock(chain, ALICE, 40)
    lock(chain, BOB, 40)
    with pytest.raises(AssertionError, match="less than this locked"):
        chain.call("con_dao_power", "unlock", token="con_token", amount=41)


@pytest.mark.parametrize("donation", [0, 1])
def test_a_token_that_takes_a_fee_is_refused(chain, donation):
    source = """
balances = Hash(default_value=0)

@export
def balance_of(address: str):
    return balances[address]

@export
def transfer_from(amount: decimal, to: str, main_account: str):
    balances[to] += amount - 1
"""
    chain.deploy("con_fee_token", source)
    if donation:
        # A previous transfer outside lock must not pay the next depositor's fee.
        chain.call(
            "con_fee_token",
            "transfer_from",
            BOB,
            amount=donation + 1,
            to="con_dao_power",
            main_account=BOB,
        )
    with pytest.raises(AssertionError, match="did not arrive"):
        chain.call("con_dao_power", "lock", token="con_fee_token", amount=10)
    assert power(chain, ALICE, "lock-con_fee_token") == 0
    assert chain.call("con_fee_token", "balance_of", address="con_dao_power") == donation


def test_a_full_deposit_is_refused_when_an_earlier_lock_lacks_backing(chain):
    source = (
        TOKEN
        + """
@export
def halve(address: str):
    balances[address] = balances[address] / 2
"""
    )
    token = "con_rebasing_token"
    chain.deploy(token, source, holders={ALICE: 10, BOB: 10})
    for account in (ALICE, BOB):
        chain.call(token, "approve", account, amount=10, to="con_dao_power")
    chain.call("con_dao_power", "lock", ALICE, token=token, amount=10)
    chain.call(token, "halve", address="con_dao_power")
    with pytest.raises(AssertionError, match="did not arrive"):
        chain.call("con_dao_power", "lock", BOB, token=token, amount=10)
    assert chain.call(token, "balance_of", address=BOB) == 10
    assert power(chain, BOB, "lock-" + token) == 0


@pytest.fixture
def fee_token(chain):
    token = "con_fees"
    source = (
        TOKEN.replace(
            "balances[ctx.caller] -= amount",
            "balances[ctx.caller] -= amount + fees['sender']",
        )
        .replace(
            "balances[main_account] -= amount",
            "balances[main_account] -= amount + fees['sender']",
        )
        .replace("balances[to] += amount", "balances[to] += amount - fees['recipient']")
    )
    source += """
fees = Hash(default_value=0)

@export
def charge(side: str, amount: int):
    fees[side] = amount
"""
    chain.deploy(token, source, holders={ALICE: 20, BOB: 20})
    for account in (ALICE, BOB):
        chain.call(token, "approve", account, amount=10, to="con_dao_power")
    return token


def test_a_lock_cannot_charge_more_tokens_than_requested(chain, fee_token):
    chain.call(fee_token, "charge", side="sender", amount=1)
    with pytest.raises(AssertionError, match="debit"):
        chain.call("con_dao_power", "lock", token=fee_token, amount=10)
    assert chain.call(fee_token, "balance_of", address=ALICE) == 20
    assert power(chain, ALICE, "lock-" + fee_token) == 0


@pytest.mark.parametrize("side", ["sender", "recipient"])
def test_a_withdrawal_fee_cannot_consume_a_lock_or_a_pending_payment(chain, fee_token, side):
    for account in (ALICE, BOB):
        chain.call("con_dao_power", "lock", account, token=fee_token, amount=10)
        chain.call("con_dao_power", "unlock", account, token=fee_token, amount=10)
    chain.wait()
    chain.wait(UNLOCK_SECONDS)
    chain.call(fee_token, "charge", side=side, amount=1)

    with pytest.raises(AssertionError, match="withdrawal"):
        chain.call("con_dao_power", "withdraw", ALICE, token=fee_token)
    assert chain.call(fee_token, "balance_of", address=ALICE) == 10
    assert chain.call(fee_token, "balance_of", address="con_dao_power") == 20

    # Neither member needs to start the wait again once the fee is gone.
    chain.call(fee_token, "charge", side=side, amount=0)
    for account in (ALICE, BOB):
        chain.call("con_dao_power", "withdraw", account, token=fee_token)
        assert chain.call(fee_token, "balance_of", address=account) == 20
    assert chain.call(fee_token, "balance_of", address="con_dao_power") == 0


def test_delegated_power_follows_later_locks_and_comes_back(chain):
    lock(chain, ALICE, 40)
    lock(chain, BOB, 5)
    chain.call("con_dao_power", "delegate", book=BOOK, to=BOB)
    assert (power(chain, ALICE), power(chain, BOB)) == (0, 45)
    lock(chain, ALICE, 10)
    assert power(chain, BOB) == 55
    # Bob cannot pass on what others gave him.
    chain.call("con_dao_power", "delegate", BOB, book=BOOK, to=CAROL)
    assert (power(chain, BOB), power(chain, CAROL)) == (50, 5)
    chain.call("con_dao_power", "delegate", book=BOOK, to=ALICE)
    assert (power(chain, ALICE), power(chain, BOB)) == (50, 0)
    assert chain.call("con_dao_power", "total_power", book=BOOK) == 55


def test_a_delegation_can_change_while_nothing_is_locked(chain):
    def delegate(to):
        chain.call("con_dao_power", "delegate", book=BOOK, to=to)
        about = chain.call("con_dao_power", "get_account", book=BOOK, account=ALICE)
        assert (about["units"], about["power"], about["delegate"]) == (0, 0, to)

    lock(chain, ALICE, 40)
    chain.call("con_dao_power", "delegate", book=BOOK, to=BOB)
    chain.call("con_dao_power", "unlock", token="con_token", amount=40)
    delegate(CAROL)
    lock(chain, ALICE, 10)
    assert [power(chain, each) for each in (ALICE, BOB, CAROL)] == [0, 0, 10]
    chain.call("con_dao_power", "unlock", token="con_token", amount=10)
    delegate(ALICE)
    lock(chain, ALICE, 10)
    assert [power(chain, each) for each in (ALICE, BOB, CAROL)] == [10, 0, 0]
    assert chain.call("con_dao_power", "total_power", book=BOOK) == 10


def test_delegation_needs_a_new_target_and_a_valid_name(chain):
    with pytest.raises(AssertionError, match="already votes for you"):
        chain.call("con_dao_power", "delegate", book=BOOK, to=ALICE)
    for name in ("", "a:b", "A" * 64, "a" * 65):
        with pytest.raises(AssertionError, match="lowercase address"):
            chain.call("con_dao_power", "delegate", book=BOOK, to=name)


def test_seats_belong_to_the_calling_contract_only(chain):
    chain.call("con_dao_power", "set_seats", MALLORY, account=MALLORY, seats=1000)
    assert chain.call("con_dao_power", "total_power", book=BOOK) == 0
    assert power(chain, MALLORY, f"seat-{MALLORY}") == 1000


def test_seats_must_change_and_one_must_remain(chain):
    for seats, message in ((0, "already has"), (-1, "cannot be negative")):
        with pytest.raises(AssertionError, match=message):
            chain.call("con_dao_power", "set_seats", account=BOB, seats=seats)
    chain.call("con_dao_power", "set_seats", account=BOB, seats=2)
    with pytest.raises(AssertionError, match="At least one seat"):
        chain.call("con_dao_power", "set_seats", account=BOB, seats=0)


def test_members_are_listed_once_in_pages(chain):
    for account in (ALICE, BOB, ALICE, CAROL):
        lock(chain, account, 5)
    page = chain.call("con_dao_power", "list_members", book=BOOK, offset=1, limit=1)
    assert (page["count"], page["total"]) == (3, 20)
    assert page["items"] == [{"account": BOB, "units": 5, "power": 5, "delegate": BOB}]
    rest = chain.call("con_dao_power", "list_members", book=BOOK, offset=2)
    assert [item["account"] for item in rest["items"]] == [CAROL]
    for offset, limit in ((-1, 5), (0, 0), (0, 101)):
        with pytest.raises(AssertionError, match="Invalid page"):
            chain.call("con_dao_power", "list_members", book=BOOK, offset=offset, limit=limit)


def test_an_account_shows_its_pending_withdrawal(chain):
    lock(chain, ALICE, 40)
    chain.call("con_dao_power", "unlock", token="con_token", amount=15)
    waiting = chain.call("con_dao_power", "get_account", book=BOOK, account=ALICE)["withdrawal"]
    assert waiting == {"amount": 15, "available_at": None}
    chain.wait()
    waiting = chain.call("con_dao_power", "get_account", book=BOOK, account=ALICE)["withdrawal"]
    assert str(waiting["available_at"]) == "2027-01-01 01:00:02"


@pytest.mark.parametrize("seconds", [0, 2592000])
def test_the_unlock_period_reaches_its_limits(chain, seconds):
    from conftest import CONTRACTS

    chain.deploy(
        "con_other", (CONTRACTS / "con_dao_power.py").read_text(), unlock_period_seconds=seconds
    )


@pytest.mark.parametrize("seconds", [-1, 2592001])
def test_the_unlock_period_has_limits(chain, seconds):
    from conftest import CONTRACTS

    with pytest.raises(AssertionError, match="0 to 30 days"):
        chain.deploy(
            "con_other", (CONTRACTS / "con_dao_power.py").read_text(), unlock_period_seconds=seconds
        )


def test_who_leaves_is_no_member_until_they_return(chain):
    def members():
        page = chain.call("con_dao_power", "list_members", book=BOOK, limit=100)
        assert page["count"] == len(page["items"])
        return [item["account"] for item in page["items"]]

    def unlock(account, amount):
        chain.call("con_dao_power", "unlock", account, token="con_token", amount=amount)

    for account in (ALICE, BOB, CAROL):
        lock(chain, account, 5)
    unlock(ALICE, 4)
    assert members() == [ALICE, BOB, CAROL]
    unlock(ALICE, 1)
    assert members() == [CAROL, BOB]
    unlock(BOB, 5)
    assert members() == [CAROL]
    chain.call("con_dao_power", "cancel_unlock", BOB, token="con_token")
    lock(chain, ALICE, 1)
    assert members() == [CAROL, BOB, ALICE]
    unlock(CAROL, 5)
    unlock(BOB, 5)
    unlock(ALICE, 1)
    assert members() == []


def test_every_change_of_power_is_an_event(chain):
    def events(function, signer=ALICE, **arguments):
        return chain.events("con_dao_power", function, signer, **arguments)

    about = {"token": "con_token", "account": ALICE}
    chain.call("con_token", "approve", amount=40, to="con_dao_power")
    assert events("lock", token="con_token", amount=40) == [("Locked", {**about, "amount": 40})]
    assert events("delegate", book=BOOK, to=BOB) == [
        ("Delegated", {"book": BOOK, "account": ALICE, "to": BOB})
    ]
    unlock = {"token": "con_token", "amount": 15}
    assert events("unlock", **unlock) == [("UnlockStarted", {**about, "amount": 15})]
    assert events("cancel_unlock", token="con_token") == [
        ("UnlockCancelled", {**about, "amount": 15})
    ]
    events("unlock", **unlock)
    chain.wait()
    chain.wait(UNLOCK_SECONDS)
    assert events("withdraw", token="con_token") == [("Withdrawn", {**about, "amount": 15})]
    assert events("set_seats", "con_club", account=BOB, seats=2) == [
        ("SeatsChanged", {"dao": "con_club", "account": BOB, "seats": 2})
    ]
