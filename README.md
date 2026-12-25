# xian-dao

`xian-dao` lets a group hold funds together and decide by vote what happens with
them. It contains the contracts and the website for them.

A DAO on Xian is one contract. Its account is the treasury. A proposal is a list
of contract calls, such as a payment. When members approve it, the DAO makes those
calls itself. Nobody else can move its funds or change its rules: there is no owner,
no upgrade function and no fee.

## Quick Start

Website, against a node on this computer:

```bash
cd web
npm install
npm run dev      # http://localhost:5190
npm test
npm run build    # static files in web/dist/
```

The packages of `../xian-js` must be built first (`npm ci && npm run build` there).

Contracts:

```bash
uv sync --group dev
uv run pytest -q
```

Networks started from `xian-configs` have both shared contracts in their genesis block.
Install them on a chain that lacks them:

```bash
export XIAN_WALLET_PRIVATE_KEY=...   # pays for it, and gets no rights over the contracts
uv run --group deploy python scripts/deploy.py --node-url http://127.0.0.1:26657
```

[scripts](scripts/README.md) also describes how to fill a local network with demo data.

## How It Works

```mermaid
flowchart LR
  Account -->|lock tokens, delegate| Power["con_dao_power"]
  Account -->|create_dao| Factory["con_dao_factory"]
  Factory -->|deploys| DAO["one contract per DAO"]
  Account -->|propose, vote, execute| DAO
  DAO -->|votes at an earlier block| Power
  DAO -->|approved calls| Any["tokens and other contracts"]
```

1. **Votes.** A DAO votes with a token or with seats. With a token, one locked token
   is one vote. With seats, each member on a list has a number of votes. Votes can
   be delegated.
2. **Proposal.** It has a title, an optional reason and up to ten calls. Votes count
   as they stood in the block before it, so tokens bought or borrowed later do not.
3. **Vote.** For, against or abstain, once and final, with an optional public reason.
4. **Waiting time.** An approved proposal with calls waits before it can run, so
   members can react.
5. **Execution.** Anyone can run it within 14 days. All calls happen or none.

The full rules and the reasons for them are in [contracts](contracts/README.md).

## Website

- **Home** shows the open votes of all DAOs and the list of DAOs.
- **A DAO** shows its treasury, open votes, members and rules, and what the connected
  account can do with its votes.
- **A proposal** states its result in one sentence, says in words what each call does,
  and tries every call against the current chain, so voters see if it would fail.
- **New proposal** has forms for payments, rules, seats, the profile and the guardian,
  and one for any other contract call.
- **Create a DAO** explains the chosen rules in words and warns about risky ones.

Everything can be read without a wallet. Votes and proposals are confirmed in the
Xian browser wallet or, through WalletConnect, in a wallet on a phone.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_XIAN_RPC_URL` | `http://127.0.0.1:26657` | The node the site reads. Visitors can choose another one in the footer. |
| `VITE_DAO_FACTORY` | `con_dao_factory` | Name of the factory contract |
| `VITE_DAO_POWER` | `con_dao_power` | Name of the contract that counts votes |
| `VITE_WALLETCONNECT_PROJECT_ID` | the project of this site | Empty turns WalletConnect off |

`web/dist/` is a single-page app: the web server has to answer unknown paths with
`index.html`.

## Limits

- The contracts have not been audited by an outside party.
- The token of a DAO, and whether it votes by token or by seats, cannot change.
- Tokens that charge a fee on transfer cannot be locked for votes.
- A node without an index (BDS) cannot list every token a treasury holds. The site
  says so and shows XIAN and the DAO's own token.

## Repository Layout

- [contracts](contracts/README.md): the three contracts
- [scripts](scripts/README.md): build, install, demo data and costs
- [web](web/src/README.md): the website. All `npm` commands run in `web/`.
- [tests](tests/README.md): contract tests
- [contract-bundle.json](contract-bundle.json): the contracts with their hashes, for other tools
