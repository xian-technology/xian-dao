import subprocess
import sys

import pytest
from conftest import ALICE, BOB, DAVE, MALLORY, ROOT, RULES, SEAT_RULES, Dao


def test_the_factory_carries_the_current_dao_source():
    subprocess.run([sys.executable, ROOT / "scripts/build_factory.py", "--check"], check=True)


def test_created_daos_are_listed_newest_first(chain):
    Dao(chain, "con_one", token="con_token", settings=RULES, purpose="First")
    Dao(chain, "con_two", seats={ALICE: 2, BOB: 1}, settings=SEAT_RULES)
    page = chain.call("con_dao_factory", "list_daos")
    assert page["count"] == 2
    assert [item["contract"] for item in page["items"]] == ["con_two", "con_one"]
    newest = page["items"][0]
    assert (newest["creator"], newest["total_power"], newest["token"]) == (ALICE, 3, None)
    assert [
        d["contract"] for d in chain.call("con_dao_factory", "list_daos", offset=1)["items"]
    ] == ["con_one"]
    with pytest.raises(AssertionError, match="Invalid page"):
        chain.call("con_dao_factory", "list_daos", limit=51)


def test_only_daos_of_the_factory_have_a_creation_record(chain):
    Dao(chain, "con_one", token="con_token", settings=RULES)
    assert chain.call("con_dao_factory", "get_creation", contract="con_one")["creator"] == ALICE
    assert chain.call("con_dao_factory", "get_creation", contract="con_token") is None


def test_fees_earned_by_a_dao_go_to_its_treasury(chain):
    Dao(chain, "con_one", token="con_token", settings=RULES)
    assert chain.client.raw_driver.get_contract_developer("con_one") == "con_one"
    assert chain.client.raw_driver.get_owner("con_one") is None


@pytest.mark.parametrize(
    ("options", "message"),
    [
        ({"settings": RULES}, "either a token or seats"),
        ({"settings": RULES, "token": "con_token", "seats": {ALICE: 1}}, "either a token or seats"),
        ({"settings": RULES, "token": "time_checkpoints"}, "is not a token"),
        ({"settings": SEAT_RULES, "seats": {}}, "1 to 50 members"),
        ({"settings": SEAT_RULES, "seats": {ALICE: 0}}, "already has"),
        ({"settings": SEAT_RULES, "seats": {"Not An Account": 1}}, "lowercase address"),
        ({"settings": SEAT_RULES, "seats": {ALICE: 1}, "guardian": "A B"}, "Guardian must be"),
        (
            {"settings": SEAT_RULES, "seats": {ALICE: 1}, "purpose": "x" * 501},
            "Purpose is too long",
        ),
    ],
)
def test_a_dao_with_wrong_terms_is_not_created(chain, options, message):
    with pytest.raises(AssertionError, match=message):
        Dao(chain, **options)
    assert chain.call("con_dao_factory", "list_daos")["count"] == 0


def test_a_council_starts_with_fifty_members_at_most(chain):
    members = {f"{number:064x}": 1 for number in range(51)}
    with pytest.raises(AssertionError, match="1 to 50 members"):
        Dao(chain, seats=members, settings=SEAT_RULES)
    members.popitem()
    assert Dao(chain, seats=members, settings=SEAT_RULES).call("get_dao")["total_power"] == 50


def test_a_name_can_be_taken_once(chain):
    Dao(chain, "con_one", token="con_token", settings=RULES)
    with pytest.raises(RuntimeError, match="already exists"):
        chain.call(
            "con_dao_factory",
            "create_dao",
            MALLORY,
            contract="con_one",
            name="Copy",
            settings=SEAT_RULES,
            seats={DAVE: 1},
        )
