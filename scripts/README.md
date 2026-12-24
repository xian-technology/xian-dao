# Scripts

## Purpose

Build, install and measure the contracts.

## Contents

- `build_factory.py` puts the DAO source into the factory and updates the hashes in
  `contract-bundle.json`. `--check` only reports whether they are current.
- `factory_template.py` is the factory without the DAO source. Edit it, not the result.
- `deploy.py` installs both contracts on a chain that lacks them. Contracts that exist,
  from the genesis block or an earlier run, are left alone.
- `seed_demo.py` fills a **disposable local** network with two DAOs and several
  proposals. It takes about seven minutes, because the first votes really run.
- `measure_chi.py` prints what each action costs.

## Notes

Transactions are signed with `XIAN_WALLET_PRIVATE_KEY`. The demo accounts have public,
worthless keys. Never use them on a real network.

A disposable network comes from `../xian-stack`:

```bash
uv run python scripts/backend.py malachite-localnet-init --home /tmp/dao-chain --chain-id xian-dao-local-1 --nodes 1
uv run python scripts/backend.py malachite-localnet-start --home /tmp/dao-chain --abci-dir ../xian-abci
```
