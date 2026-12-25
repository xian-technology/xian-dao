"""Print what each action costs in chi, without the bytes of the signed transaction.

uv run python scripts/measure_chi.py
"""

import sys
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tests"))

from conftest import (  # noqa: E402
    ALICE,
    BOB,
    CAROL,
    CONTRACTS,
    DAVE,
    DAY,
    HOUR,
    RULES,
    SEAT_RULES,
    TOKEN,
    Chain,
    payment,
)
from contracting.local import ContractingClient  # noqa: E402

CHI = 1_000_000


def measure(chain, label, contract, function, signer=ALICE, /, **kwargs):
    proxy = chain.client.get_contract_proxy(contract)
    output = getattr(proxy, function)(
        signer=signer,
        environment=chain.environment,
        metering=True,
        chi=CHI,
        return_full_output=True,
        **kwargs,
    )
    if output["status_code"] != 0:
        raise SystemExit(f"{label}: {output['result']}")
    print(f"{label:<48}{output['chi_used']:>8,}")
    return output["result"]


def main():
    with (
        TemporaryDirectory() as storage,
        ContractingClient(signer="sys", storage_home=Path(storage), metering=False) as client,
    ):
        chain = Chain(client)
        holders = {f"{n:064x}": 1000 for n in range(1, 41)} | {ALICE: 1000, BOB: 1000, CAROL: 1000}
        chain.deploy("con_token", TOKEN, holders=holders)
        for name in ("con_dao_power", "con_dao_factory"):
            chain.deploy(name, (CONTRACTS / f"{name}.py").read_text())
        measure(
            chain,
            "create a DAO for a token",
            "con_dao_factory",
            "create_dao",
            contract="con_a",
            name="A",
            token="con_token",
            settings=RULES,
        )
        measure(
            chain,
            "create a DAO with 3 seats",
            "con_dao_factory",
            "create_dao",
            contract="con_b",
            name="B",
            seats={ALICE: 1, BOB: 1, CAROL: 1},
            settings=SEAT_RULES,
        )
        for holder in holders:
            chain.call("con_token", "approve", holder, amount=1000, to="con_dao_power")
        measure(
            chain, "lock tokens, first time", "con_dao_power", "lock", token="con_token", amount=300
        )
        for holder in list(holders)[:-1]:
            if holder != ALICE:
                chain.call("con_dao_power", "lock", holder, token="con_token", amount=100)
        chain.wait()
        measure(chain, "lock more", "con_dao_power", "lock", token="con_token", amount=1)
        measure(
            chain, "delegate", "con_dao_power", "delegate", BOB, book="lock-con_token", to=ALICE
        )
        chain.call("con_token", "transfer", CAROL, amount=500, to="con_a")
        chain.wait()
        measure(
            chain,
            "propose a payment",
            "con_a",
            "propose",
            title="Pay Dave",
            description="x" * 500,
            calls=[payment(5, DAVE)],
        )
        chain.wait()
        voters = list(holders)[:12]
        for number, voter in enumerate(voters, 1):
            if number in (1, 2, 12):
                measure(
                    chain,
                    f"vote number {number}{' turns the result' * (number == 12)}",
                    "con_a",
                    "vote",
                    voter,
                    proposal_id=1,
                    choice="for",
                )
            else:
                chain.call("con_a", "vote", voter, proposal_id=1, choice="for")
            chain.wait(0)
        measure(
            chain,
            "vote that changes nothing else",
            "con_a",
            "vote",
            ALICE,
            proposal_id=1,
            choice="for",
        )
        measure(chain, "read a page of proposals", "con_a", "list_proposals")
        measure(chain, "read the list of DAOs", "con_dao_factory", "list_daos")
        measure(chain, "read 40 members", "con_dao_power", "list_members", book="lock-con_token")
        chain.wait(3 * DAY)
        chain.wait(DAY)
        measure(chain, "execute a payment", "con_a", "execute", proposal_id=1)
        measure(chain, "unlock", "con_dao_power", "unlock", token="con_token", amount=100)
        chain.wait()
        chain.wait(30 * DAY + HOUR)
        measure(chain, "withdraw", "con_dao_power", "withdraw", token="con_token")


if __name__ == "__main__":
    main()
