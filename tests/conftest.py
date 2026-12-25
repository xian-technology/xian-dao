"""A small chain around the native VM: blocks, block time and the node's time keeper."""

import os
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest
from contracting import constants
from contracting.local import ContractingClient
from xian_runtime_types.time import Datetime

ROOT = Path(__file__).resolve().parents[1]
CONTRACTS = ROOT / "contracts"
CONFIGS = Path(os.environ.get("XIAN_CONFIGS_DIR", ROOT.parent / "xian-configs"))
ALICE, BOB, CAROL, DAVE, MALLORY = (letter * 64 for letter in "abcde")
UNLOCK_SECONDS = 3600
HOUR = 3600
DAY = 24 * HOUR

RULES = {
    "voting_seconds": 3 * DAY,
    "delay_seconds": DAY,
    "quorum_percent": 20,
    "quorum_votes": 100,
    "approval_percent": 50,
    "proposal_votes": 10,
    "early_close": False,
}
SEAT_RULES = {**RULES, "quorum_votes": 0, "proposal_votes": 0, "quorum_percent": 50}


def pytest_configure(config):
    storage = TemporaryDirectory(prefix="xian-dao-tests-")
    config.add_cleanup(storage.cleanup)
    patch = pytest.MonkeyPatch()
    patch.setattr(constants, "STORAGE_HOME", Path(storage.name))
    config.add_cleanup(patch.undo)


class Chain:
    """Every call runs in the current block; `wait` starts a new one."""

    def __init__(self, client):
        self.client = client
        self.height = 1
        self.time = datetime(2027, 1, 1)
        self.deploy("time_checkpoints", (CONFIGS / "contracts/time_checkpoints.s.py").read_text())
        self.keep_time()

    @property
    def environment(self):
        t = self.time
        return {
            "block_num": self.height,
            "now": Datetime(t.year, t.month, t.day, t.hour, t.minute, t.second),
            "chain_id": "dao-test",
        }

    def deploy(self, name, source, signer="sys", **args):
        self.client.environment = self.environment
        self.client.submit(source, name=name, owner=None, constructor_args=args, signer=signer)

    def keep_time(self):
        self.call("time_checkpoints", "process_time_anchors", "__time_checkpoints__")

    def wait(self, seconds=2):
        self.height += 1
        self.time += timedelta(seconds=seconds)
        self.keep_time()

    def call(self, contract, function, signer=ALICE, /, **kwargs):
        proxy = self.client.get_contract_proxy(contract)
        return getattr(proxy, function)(signer=signer, environment=self.environment, **kwargs)

    def events(self, contract, function, signer=ALICE, /, **kwargs):
        """What wallets and indexers are told: each event with its indexed and other fields."""
        output = self.call(contract, function, signer, return_full_output=True, **kwargs)
        assert output["status_code"] == 0, output["result"]
        return [
            (each["event"], {**each["data_indexed"], **each["data"]})
            for each in output["events"]
            if each["contract"].startswith("con_") and each["contract"] != "con_token"
        ]


TOKEN = """
balances = Hash(default_value=0)
approvals = Hash(default_value=0)

@construct
def seed(holders: dict):
    for holder in holders:
        balances[holder] = holders[holder]

@export
def balance_of(address: str):
    return balances[address]

@export
def transfer(amount: decimal, to: str):
    assert amount > 0 and balances[ctx.caller] >= amount, "Not enough balance."
    balances[ctx.caller] -= amount
    balances[to] += amount

@export
def approve(amount: decimal, to: str):
    approvals[ctx.caller, to] = amount

@export
def transfer_from(amount: decimal, to: str, main_account: str):
    assert approvals[main_account, ctx.caller] >= amount, "Not approved."
    assert balances[main_account] >= amount, "Not enough balance."
    approvals[main_account, ctx.caller] -= amount
    balances[main_account] -= amount
    balances[to] += amount
"""


@pytest.fixture
def chain(tmp_path):
    with ContractingClient(signer="sys", storage_home=tmp_path) as client:
        chain = Chain(client)
        holders = {ALICE: 1000, BOB: 1000, CAROL: 1000, DAVE: 1000}
        chain.deploy("con_token", TOKEN, holders=holders)
        chain.deploy(
            "con_dao_power",
            (CONTRACTS / "con_dao_power.py").read_text(),
            unlock_period_seconds=UNLOCK_SECONDS,
        )
        chain.deploy("con_dao_factory", (CONTRACTS / "con_dao_factory.py").read_text())
        yield chain


def lock(chain, account, amount):
    chain.call("con_token", "approve", account, amount=amount, to="con_dao_power")
    chain.call("con_dao_power", "lock", account, token="con_token", amount=amount)


class Dao:
    def __init__(self, chain, name="con_club", **options):
        self.chain = chain
        self.name = name
        chain.call("con_dao_factory", "create_dao", contract=name, name="Club", **options)
        chain.wait()

    def call(self, function, signer=ALICE, /, **kwargs):
        return self.chain.call(self.name, function, signer, **kwargs)

    def propose(self, *calls, signer=ALICE, title="A proposal", **options):
        """Open a vote and move on to the block where its clock is known."""
        number = self.call("propose", signer, title=title, calls=list(calls), **options)
        self.chain.wait()
        return number

    def vote(self, number, **votes):
        """Vote and move on to the next block, which comes at once on a running chain."""
        for choice, accounts in votes.items():
            for account in accounts:
                self.call("vote", account, proposal_id=number, choice=choice.strip("_"))
        self.chain.wait(0)

    def get(self, number):
        return self.call("get_proposal", proposal_id=number)

    def status(self, number):
        return self.get(number)["status"]

    def own(self, function, **kwargs):
        """An action by which the DAO changes itself."""
        return {"contract": self.name, "function": function, "kwargs": kwargs}

    def pass_and_execute(self, *calls, by=(ALICE, BOB)):
        number = self.propose(*calls)
        self.vote(number, for_=by)
        self.chain.wait(3 * DAY)
        self.chain.wait(DAY)
        self.call("execute", MALLORY, proposal_id=number)
        return number


@pytest.fixture
def token_dao(chain):
    """Alice 300, Bob 200 and Carol 100 votes; the treasury holds 500 tokens."""
    for account, amount in ((ALICE, 300), (BOB, 200), (CAROL, 100)):
        lock(chain, account, amount)
    dao = Dao(chain, token="con_token", settings=RULES)
    chain.call("con_token", "transfer", DAVE, amount=500, to=dao.name)
    return dao


@pytest.fixture
def seat_dao(chain):
    return Dao(chain, "con_council", seats={ALICE: 1, BOB: 1, CAROL: 1}, settings=SEAT_RULES)


def payment(amount, to, token="con_token"):
    return {"contract": token, "function": "transfer", "kwargs": {"amount": amount, "to": to}}
