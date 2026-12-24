"""Fill a disposable local chain with two DAOs to look at. Never run this on a public chain.

    export XIAN_WALLET_PRIVATE_KEY=...   # an account with XIAN, such as the localnet's founder
    uv run --group deploy python scripts/seed_demo.py --node-url http://127.0.0.1:37000

Takes about seven minutes, because the first votes really run for five.
"""

import argparse
import hashlib
import os
import time

from xian_py import Wallet, Xian

NAMES = ("ada", "ben", "cleo", "dev", "eli")
WEIGHTS = {"ada": 42000, "ben": 31000, "cleo": 18500, "dev": 9000, "eli": 4500}
DAY = 86400
CHI_MARGIN = 100
RIVER, TOKEN, COUNCIL, POWER = (
    "con_river_dao",
    "con_river_token",
    "con_core_council",
    "con_dao_power",
)
QUICK = {
    "voting_seconds": 300,
    "delay_seconds": 30,
    "quorum_percent": 10,
    "quorum_votes": 5000,
    "approval_percent": 50,
    "proposal_votes": 1000,
    "early_close": False,
}


def demo_key(name: str) -> str:
    """Keys anyone can derive: good for a throwaway chain only."""
    return hashlib.sha256(f"xian-dao-demo:{name}".encode()).hexdigest()


class Demo:
    def __init__(self, node_url: str, founder_key: str):
        keys = {"founder": founder_key} | {name: demo_key(name) for name in NAMES}
        self.wallets = {name: Wallet(private_key=key) for name, key in keys.items()}
        self.clients = {n: Xian(node_url, wallet=w) for n, w in self.wallets.items()}

    def address(self, name):
        return self.wallets[name].public_key

    def send(self, name, contract, function, /, **kwargs):
        client = self.clients[name]
        # The first anchor request of a block costs more than one simulated after another.
        chi = client.estimate_chi(contract, function, kwargs)["estimated"] + CHI_MARGIN
        result = client.contract(contract).send(function, kwargs=kwargs, chi=chi, wait_for_tx=True)
        if result.receipt is None or not result.receipt.success:
            message = result.receipt.message if result.receipt else result.message
            raise SystemExit(f"{name} {contract}.{function}: {message}")

    def propose(self, name, contract, title, description, *calls):
        self.send(
            name, contract, "propose", title=title, description=description, calls=list(calls)
        )
        return self.clients[name].get_state(contract, "proposal_count")

    def vote(self, contract, proposal_id, **choices):
        for name, choice in choices.items():
            choice, _, reason = choice.partition(": ")
            self.send(name, contract, "vote", proposal_id=proposal_id, choice=choice, reason=reason)


def transfer(token, amount, to):
    return {"contract": token, "function": "transfer", "kwargs": {"amount": amount, "to": to}}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--node-url", default="http://127.0.0.1:37000")
    options = parser.parse_args()
    demo = Demo(options.node_url, os.environ["XIAN_WALLET_PRIVATE_KEY"])
    print({name: demo.address(name) for name in NAMES})

    for name in NAMES:
        demo.send("founder", "currency", "transfer", amount=2000, to=demo.address(name))
    demo.send(
        "founder",
        "token_factory",
        "create_token",
        token_contract=TOKEN,
        token_name="River",
        token_symbol="RIVER",
        initial_supply=250000,
    )
    demo.send(
        "founder",
        "con_dao_factory",
        "create_dao",
        contract=RIVER,
        name="River Collective",
        purpose="Pays for the open-source tools that Xian developers use every day.",
        link="https://xian.technology",
        token=TOKEN,
        settings=QUICK,
        guardian=demo.address("eli"),
    )
    demo.send(
        "founder",
        "con_dao_factory",
        "create_dao",
        contract=COUNCIL,
        name="Core Council",
        purpose="Five maintainers who release the node software and look after its budget.",
        seats={demo.address(name): 1 for name in NAMES},
        settings={
            **QUICK,
            "quorum_votes": 0,
            "proposal_votes": 0,
            "quorum_percent": 60,
            "voting_seconds": 3 * DAY,
            "delay_seconds": DAY,
            "early_close": True,
        },
    )
    for name, amount in WEIGHTS.items():
        demo.send("founder", TOKEN, "transfer", amount=amount + 1500, to=demo.address(name))
        demo.send(name, TOKEN, "approve", amount=amount, to=POWER)
        demo.send(name, POWER, "lock", token=TOKEN, amount=amount)
    demo.send("founder", TOKEN, "transfer", amount=80000, to=RIVER)
    demo.send("founder", "currency", "transfer", amount=12500, to=RIVER)
    demo.send("founder", "currency", "transfer", amount=3200, to=COUNCIL)
    time.sleep(3)

    grant = demo.propose(
        "ada",
        RIVER,
        "Fund the contract linter for a quarter",
        "The linter catches most mistakes before a contract is deployed, and it has no paid "
        "maintainer.\n\nThis pays Cleo 2,400 XIAN for three months of work: weekly releases, "
        "answers to open issues within two days and editor support.",
        transfer("currency", 2400, demo.address("cleo")),
    )
    logo = demo.propose(
        "dev",
        RIVER,
        "Buy an ad on a conference bus",
        "One week on the shuttle bus of a Python conference.",
        transfer("currency", 6000, demo.address("dev")),
    )
    rules = demo.propose(
        "ben",
        RIVER,
        "Give votes three days and payments one",
        "Five minutes were fine for setting up. From now on everybody should have time to read.",
        {
            "contract": RIVER,
            "function": "change_rules",
            "kwargs": {"settings": {"voting_seconds": 3 * DAY, "delay_seconds": DAY}},
        },
    )
    demo.vote(RIVER, grant, ada="for: It saves me an hour a week.", ben="for", dev="abstain")
    demo.vote(
        RIVER,
        logo,
        dev="for",
        ada="against: Nobody can measure what this brings.",
        ben="against",
        cleo="against",
    )
    demo.vote(RIVER, rules, ada="for", ben="for", cleo="for", eli="for")
    print("Waiting for the first votes to end.")
    time.sleep(345)
    demo.send("eli", RIVER, "execute", proposal_id=grant)
    demo.send("eli", RIVER, "execute", proposal_id=rules)

    audit = demo.propose(
        "cleo",
        RIVER,
        "Pay for an outside audit of the staking contract",
        "Staking holds more tokens than any other contract in the library. Two reviewers offered "
        "to audit it for 4,000 XIAN and publish the report.\n\nHalf is paid now. The rest follows "
        "in a second proposal once the report is public.",
        transfer("currency", 2000, demo.address("dev")),
    )
    demo.vote(
        RIVER, audit, ada="for: Long overdue.", dev="abstain: I would be one of the reviewers."
    )
    survey = demo.propose(
        "ben",
        RIVER,
        "Should we publish a yearly report?",
        "A page on what we funded and what came of it. This only records the decision.",
    )
    demo.vote(RIVER, survey, ada="against", eli="for")
    release = demo.propose(
        "ben",
        COUNCIL,
        "Give the release server its yearly budget",
        "Hosting for the build machine and the package mirror.",
        transfer("currency", 900, demo.address("ben")),
    )
    demo.vote(COUNCIL, release, ada="for", ben="for", cleo="for")
    demo.propose(
        "ada",
        COUNCIL,
        "Add a second seat for Eli",
        "Eli now looks after two of our five repositories.",
        {
            "contract": POWER,
            "function": "set_seats",
            "kwargs": {"account": demo.address("eli"), "seats": 2},
        },
    )
    print("Done.")


if __name__ == "__main__":
    main()
