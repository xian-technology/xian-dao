"""Deploy the DAO contracts to a chain: the power ledger, then the factory.

    export XIAN_WALLET_PRIVATE_KEY=...   # who pays; gets no rights over the contracts
    uv run --group deploy python scripts/deploy.py --node-url http://127.0.0.1:26657

Contracts that already exist are left alone, so it is safe to run this again.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path

from xian_py import Wallet, Xian

ROOT = Path(__file__).resolve().parents[1]
THREE_DAYS = 259200


def bundled_sources() -> dict[str, str]:
    """The contracts to deploy, in order, checked against the hashes in the bundle."""
    sources = {}
    bundle = json.loads((ROOT / "contract-bundle.json").read_text())
    for entry in sorted(bundle["contracts"], key=lambda entry: entry["deploy_order"]):
        source = (ROOT / entry["path"]).read_text()
        if hashlib.sha256(source.encode()).hexdigest() != entry["sha256"]:
            raise SystemExit(f"{entry['path']} differs from contract-bundle.json.")
        sources[entry["name"]] = source
    return sources


def deploy(client: Xian, name: str, source: str, arguments: dict) -> str:
    if client.get_contract_source(name) is not None:
        return "already there"
    submission = client.deploy_contract(
        name=name, source=source, args=arguments, mode="checktx", wait_for_tx=True
    )
    receipt = submission.receipt
    if receipt is None or not receipt.success:
        raise SystemExit(f"{name}: {receipt.message if receipt else submission.message}")
    return "deployed"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--node-url", default="http://127.0.0.1:26657")
    parser.add_argument(
        "--unlock-seconds",
        type=int,
        default=THREE_DAYS,
        help="how long unlocked tokens stay in the contract; this can never be changed",
    )
    options = parser.parse_args()
    key = os.environ.get("XIAN_WALLET_PRIVATE_KEY")
    if not key:
        raise SystemExit("Set XIAN_WALLET_PRIVATE_KEY to the account that pays.")
    arguments = {
        "con_dao_power": {"unlock_period_seconds": options.unlock_seconds},
        "con_dao_factory": {"power": "con_dao_power"},
    }
    with Xian(options.node_url, wallet=Wallet(private_key=key)) as client:
        for name, source in bundled_sources().items():
            print(f"{name}: {deploy(client, name, source, arguments[name])}")


if __name__ == "__main__":
    main()
