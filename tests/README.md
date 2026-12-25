# Contract Tests

## Purpose

Tests of the DAO contracts in the native VM (`xian_vm_v2`), with the `time_checkpoints`
contract of `xian-configs` as the clock.

## Contents

- `test_dao.py`, `test_factory.py`, `test_power.py` — one file per contract
- `conftest.py` — a small chain on which tests move blocks and time, and the helpers
  `token_dao` and `seat_dao`

## Notes

- Run `uv run pytest -q` from the repo root.
- Set `XIAN_CONFIGS_DIR` if `xian-configs` is not a sibling checkout.
- The tests of the website are next to its code in `web/src/`.
