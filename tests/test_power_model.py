"""Random histories of locked tokens and delegations, checked against a plain model."""

import random
from decimal import Decimal, localcontext

import pytest
from conftest import ALICE, BOB, CAROL, DAVE, MALLORY, UNLOCK_SECONDS

POWER = "con_dao_power"
TOKEN = "con_token"
BOOK = "lock-con_token"
HOLDERS = (ALICE, BOB, CAROL, DAVE)
AMOUNTS = ("50", "10", "0.5", "0.000000000000000000000000000001")
STEPS = ("lock", "unlock", "unlock all", "cancel", "withdraw", "delegate", "delegate", "wait")


def number(value):
    return Decimal(str(value))


class Model:
    def __init__(self, chain):
        self.chain = chain
        self.locked = dict.fromkeys(HOLDERS, Decimal(0))
        self.waiting = {}  # account: (amount, time of the block after the unlock)
        self.delegate = {account: account for account in HOLDERS}
        self.past = {}  # height: (power of each account, total)
        self.unlocked_delegations = 0

    def power(self):
        power = dict.fromkeys((*HOLDERS, MALLORY), Decimal(0))
        for account, amount in self.locked.items():
            power[self.delegate[account]] += amount
        return power

    def expect(self, allowed, function, account, /, **kwargs):
        """The contract accepts a call exactly when the model does."""
        if allowed:
            self.chain.call(POWER, function, account, **kwargs)
        else:
            with pytest.raises(AssertionError):
                self.chain.call(POWER, function, account, **kwargs)
        return allowed

    def step(self, choose):
        name, account = choose(STEPS), choose(HOLDERS)
        locked, waiting = self.locked[account], self.waiting.get(account)
        if name == "wait":
            self.past[self.chain.height] = (self.power(), sum(self.locked.values()))
            self.chain.wait(choose((0, 60, UNLOCK_SECONDS)))
            for each, (amount, since) in self.waiting.items():
                self.waiting[each] = (amount, since or self.chain.time)
        elif name == "lock":
            amount = Decimal(choose(AMOUNTS))
            self.expect(True, "lock", account, token=TOKEN, amount=amount)
            self.locked[account] += amount
        elif name.startswith("unlock"):
            amount = locked if name == "unlock all" else Decimal(choose(AMOUNTS))
            if self.expect(0 < amount <= locked, "unlock", account, token=TOKEN, amount=amount):
                self.locked[account] -= amount
                self.waiting[account] = (amount + (waiting[0] if waiting else 0), None)
        elif name == "cancel":
            if self.expect(waiting is not None, "cancel_unlock", account, token=TOKEN):
                self.locked[account] += self.waiting.pop(account)[0]
        elif name == "withdraw":
            since = waiting and waiting[1]
            over = since and (self.chain.time - since).total_seconds() >= UNLOCK_SECONDS
            if self.expect(bool(over), "withdraw", account, token=TOKEN):
                del self.waiting[account]
        else:
            to = choose((*HOLDERS, MALLORY))
            new = to != self.delegate[account]
            if self.expect(new, "delegate", account, book=BOOK, to=to):
                self.delegate[account] = to
                self.unlocked_delegations += locked == 0

    def check(self):
        def read(function, **kwargs):
            return self.chain.call(POWER, function, book=BOOK, **kwargs)

        owed = sum(self.locked.values()) + sum(amount for amount, _ in self.waiting.values())
        assert number(self.chain.call(TOKEN, "balance_of", address=POWER)) == owed
        assert number(read("total_power")) == sum(self.locked.values())
        members = {item["account"]: item for item in read("list_members")["items"]}
        assert members.keys() == {each for each in HOLDERS if self.locked[each]}
        for account, power in self.power().items():
            about = read("get_account", account=account)
            assert number(about["power"]) == power
            assert number(about["units"]) == self.locked.get(account, 0)
            assert about["delegate"] == self.delegate.get(account, account)

    def check_past(self):
        for height, (power, total) in self.past.items():
            about = {"book": BOOK, "height": height}
            assert number(self.chain.call(POWER, "past_total", **about)) == total
            for account, expected in power.items():
                found = self.chain.call(POWER, "past_power", account=account, **about)
                assert number(found) == expected, (height, account)


@pytest.mark.parametrize("seed", range(4))
def test_random_histories_match_the_model(chain, seed):
    with localcontext(prec=60):
        choose = random.Random(seed).choice
        for account in HOLDERS:
            chain.call(TOKEN, "approve", account, amount=1_000_000, to=POWER)
        model = Model(chain)
        for _ in range(100):
            model.step(choose)
            model.check()
        for account in HOLDERS:  # Everyone leaves, chooses anew and comes back.
            if model.locked[account]:
                amount = model.locked[account]
                chain.call(POWER, "unlock", account, token=TOKEN, amount=amount)
                model.locked[account] = Decimal(0)
                model.waiting[account] = (
                    amount + model.waiting.get(account, (Decimal(0),))[0],
                    None,
                )
            to = choose([each for each in HOLDERS if each != model.delegate[account]])
            chain.call(POWER, "delegate", account, book=BOOK, to=to)
            model.delegate[account] = to
            model.check()
            chain.call(POWER, "lock", account, token=TOKEN, amount=7)
            model.locked[account] += 7
            model.check()
        chain.wait()
        model.check_past()
        assert model.unlocked_delegations
