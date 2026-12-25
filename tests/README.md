# Contract Tests

These tests run the contracts in the native VM (`xian_vm_v2`), with the
`time_checkpoints` contract of `../xian-configs` as the clock.

```bash
uv run pytest -q
```

`conftest.py` has a small chain on which tests move blocks and time, and the helpers
`token_dao` and `seat_dao`. Set `XIAN_CONFIGS_DIR` if `xian-configs` is somewhere else.
The tests of the website are next to its code in `web/src/`.
