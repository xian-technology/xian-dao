# xian-dao

[![CI](https://github.com/xian-technology/xian-dao/actions/workflows/validate.yml/badge.svg)](https://github.com/xian-technology/xian-dao/actions/workflows/validate.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

`xian-dao` lets a group hold funds together and decide by vote what happens with them.
It contains the contracts and the website.

A DAO on Xian is one contract, and the contract's account is the treasury. A proposal is
a list of contract calls, such as a payment. When members approve it, the DAO makes those
calls itself. Nobody else can move its funds or change its rules: there is no owner, no
upgrade function and no fee. The [DAO guide](https://docs.xian.technology/products/dao)
explains it for members.

## Overview

```mermaid
flowchart LR
  Account -->|lock tokens, delegate| Power["con_dao_power"]
  Account -->|create_dao| Factory["con_dao_factory"]
  Factory -->|deploys| DAO["one contract per DAO"]
  Account -->|propose, vote, execute| DAO
  DAO -->|votes at an earlier block| Power
  DAO -->|approved calls| Any["tokens and other contracts"]
```

1. **Votes.** A DAO votes with a token or with seats. With a token, one locked token is
   one vote. With seats, each member on a list has a number of votes. Votes can be
   delegated.
2. **Proposal.** It has a title, an optional reason and up to ten calls. Votes count as
   they stood in the block before it, so tokens bought or borrowed later do not.
3. **Vote.** For, against or abstain, once and final, with an optional public reason.
4. **Waiting time.** An approved proposal with calls waits before it can run, so members
   can react.
5. **Execution.** Anyone can run it within 14 days. All calls happen or none.

[contracts/README.md](contracts/README.md) has the full rules and the reasons for them.

## Status

The contracts have not been audited by an outside party, and only a vote of the network's
validators can fix a mistake in them. The website says so too. Some properties are fixed by
design or depend on the node:

- The token of a DAO, and whether it votes by token or by seats, cannot change.
- Tokens that charge a fee on transfer cannot be locked for votes. If a token adds a
  fee after you lock it, your withdrawal stays pending until you can retry it in full.
- A node without an index (BDS) cannot list every token a treasury holds. The site says so
  and shows XIAN and the DAO's own token.

## Quick Start

You need Node.js and a built checkout of
[`xian-js`](https://github.com/xian-technology/xian-js) for the website. The contracts need
Python 3.14, [`uv`](https://docs.astral.sh/uv/), and sibling checkouts of
[`xian-contracting`](https://github.com/xian-technology/xian-contracting),
[`xian-configs`](https://github.com/xian-technology/xian-configs) and
[`xian-py`](https://github.com/xian-technology/xian-py).

Run the website against a node on this computer:

```bash
cd web
npm install
npm run dev      # http://localhost:5190
```

Test the contracts:

```bash
uv sync --group dev
uv run pytest -q
```

[scripts/README.md](scripts/README.md) shows how to start a disposable network and fill it
with demo DAOs.

## Installing the Contracts

Networks created with [`xian-configs`](https://github.com/xian-technology/xian-configs)
have both shared contracts in their genesis block. Install them on a chain that lacks
them:

```bash
export XIAN_WALLET_PRIVATE_KEY=...   # pays for it, and gets no rights over the contracts
uv run --group deploy python scripts/deploy.py --node-url http://127.0.0.1:26657
```

## Website

- **Home** shows the open votes of all DAOs and the list of DAOs.
- **A DAO** shows its treasury, open votes, members and rules, and what the connected
  account can do with its votes.
- **A proposal** states its result in one sentence, says in words what each call does, and
  tries every call against the current chain, so voters see if it would fail.
- **New proposal** has forms for payments, rules, seats, the profile and the guardian, and
  one for any other contract call.
- **Create a DAO** explains the chosen rules in words and warns about risky ones.

Everything can be read without a wallet. Votes and proposals are confirmed in the Xian
browser wallet or, through WalletConnect, in a wallet on a phone.

`npm run build` writes static files to `web/dist/`. It is a single-page app, so the web
server has to answer unknown paths with `index.html`. Send the security headers with every
page, so that it runs only its own scripts and no other site can put it into a frame.
Netlify and Cloudflare Pages read them from `web/dist/_headers`; for nginx, include
`web/nginx.conf` in the `server` block.

## Configuration

The website reads these variables when it is built:

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_XIAN_RPC_URL` | `http://127.0.0.1:26657` | the node the site reads; visitors can choose another one in the footer |
| `VITE_DAO_FACTORY` | `con_dao_factory` | name of the factory contract |
| `VITE_DAO_POWER` | `con_dao_power` | name of the contract that counts votes |
| `VITE_WALLETCONNECT_PROJECT_ID` | the project of this site | empty turns WalletConnect off |

## Principles

- **The members are the only authority.** Rules, profile and guardian change only through
  an approved proposal. A guardian is optional and can only cancel.
- **Votes cannot be borrowed.** They count as of the block before the proposal.
- **Every unit counts.** Quorum and approval thresholds include any fraction of the
  smallest voting unit. A result just below either threshold cannot pass or end early.
- **Locked tokens are not in the treasury.** No DAO can touch them.
- **Words must match the call.** The site describes a call in words only if it knows it
  exactly, and shows every other call as it is.

## Key Directories

- `contracts/` — the three contracts; `con_dao_factory.py` is generated
- `contract-bundle.json` — the contracts with their hashes, for other tools
- `scripts/` — build, install, demo data and costs
- `web/` — the website; run all `npm` commands here
- `tests/` — contract tests

## Validation

```bash
uv sync --group dev
uv run ruff check .
uv run python scripts/build_factory.py --check
uv run pytest -q
( cd web && npm install && npm test && npm run build )
```

After a change to a contract, run `uv run python scripts/build_factory.py` to rebuild the
factory and the hashes.

## Related Docs

- [AGENTS.md](AGENTS.md) — guidance for AI agents and contributors
- [contracts/README.md](contracts/README.md) — rules, functions, costs and the reasons behind them
- [scripts/README.md](scripts/README.md) — build, install and demo data
- [web/src/README.md](web/src/README.md) — structure of the website
- [tests/README.md](tests/README.md) — what the tests cover
- [DAOs on the docs site](https://docs.xian.technology/products/dao) — guide for members

## License

MIT, see [LICENSE](LICENSE).
