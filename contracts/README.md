# Contracts

## Purpose

The contracts behind every DAO: one counts votes, one is the DAO, one creates DAOs.

## Contents

- `con_dao_power.py` counts votes. It holds locked tokens and the seats of DAOs, and
  remembers the votes of every account per block. It has no owner.
- `con_dao.py` is one DAO: treasury, proposals, votes and rules.
- `con_dao_factory.py` creates DAOs and lists them. It is **generated** from
  `con_dao.py` and `scripts/factory_template.py`. Do not edit it.

After any change run `uv run python scripts/build_factory.py`. It rebuilds the factory
and the hashes in `contract-bundle.json`. The tests fail when they are out of date.

The chain has to run the `time_checkpoints` system contract.

`xian-configs` deploys `con_dao_power` and `con_dao_factory` in the genesis block and
pins their hashes. After a change here, run `python3 scripts/sync-product-contracts.py`
in `../xian-configs`.

## The Rules of a DAO

| Rule | Allowed | Meaning |
| --- | --- | --- |
| `voting_seconds` | 5 minutes to 30 days | How long a vote lasts |
| `delay_seconds` | 0 to 30 days | Wait between approval and execution |
| `quorum_percent` | 0 to 100 | Share of all votes that must be cast for or abstain |
| `quorum_votes` | above 0, token DAOs only | The quorum is never lower than this |
| `approval_percent` | 50 to 100 | Share of for among for and against. For must always be more than against. |
| `proposal_votes` | 0 or more, token DAOs only | Votes needed to make a proposal |
| `early_close` | yes or no | End once the votes still missing cannot stop the approval; a certain defeat stays open |

Rules, profile and guardian change only through an approved proposal. Open proposals
keep the rules they started with.

## Decisions and Reasons

- **Votes count as of the block before the proposal.** Nobody can borrow tokens, vote
  and return them, or vote twice by moving tokens.
- **Votes against do not count towards the quorum.** Otherwise opponents could turn a
  proposal that has too little support into an approved one by voting against it.
- **A percentage is an exact minimum.** The contract rounds the required votes up
  only when the percentage leaves a fraction of the smallest token unit (10⁻³⁰).
  For instance, one of three such units cannot meet a 50% quorum. This applies to
  early decisions too. Each proposal keeps the quorum recorded at its creation.
- **A token DAO needs a fixed minimum of votes.** Without one, the first account to
  lock a token could empty a treasury. New minimums cannot be higher than the votes
  that exist, so a proposal cannot lock the DAO out.
- **A quorum nobody can reach locks the treasury for good.** There is no owner who
  could help. It happens in a token DAO when too few tokens stay locked, until
  somebody locks enough again, and with seats when too many members lose their keys.
  Leave a margin, and remove the seat of a member who is gone while the others still
  reach the quorum.
- **A late turn extends the vote.** If a vote shortly before the end changes the
  result, voting goes on for a quarter of the voting period, at most a day. It never
  lasts longer than twice the planned time.
- **Waiting starts when others can see the result.** After a halt, the first block can
  still carry the old time. So the voting time, an extension and the delay after an early
  end count from the block after the proposal or the deciding vote. If that block comes
  after the latest end of the vote, voting is over and the delay starts then.
- **Unlocking takes the votes at once and pays out later.** The waiting time is one
  setting of `con_dao_power`, three days by default. Unlocking more tokens restarts it.
- **A delegation is a choice, not an amount.** It stays when all tokens are unlocked and
  holds for tokens locked later. It can be changed or taken back at any time.
- **Locked tokens are not in the treasury.** No DAO can touch them.
- **Every lock must bring in the full amount and debit the member exactly that much.**
  A transfer sent straight to `con_dao_power` earns no votes and cannot cover a fee
  on a later deposit. The balance must also cover all locks and pending withdrawals.
- **A withdrawal pays the full amount without spending another member's tokens.**
  If the token charges either side a fee, the payment rolls back. The member can
  retry as soon as the token allows an exact transfer, without waiting again.
- **The guardian can only cancel.** It cannot cancel a proposal whose only call
  replaces the guardian, so it cannot keep itself in office. It is optional.
- **At most five open proposals per account,** so nobody can flood a DAO.
- **Fees for developers** that a DAO contract earns go to its own treasury.

`get_proposal` and `list_proposals` return `closes_at`, `ready_at` and `expires_at`. All
three are `None` in the block of the proposal. In the block of a vote that turned the
result, `closes_at` is the earliest end, and the other two are `None`.

A DAO reports each step as an event: `Proposed`, `Voted`, `ResultTurned`, `Executed`,
`Cancelled`, `RulesChanged`, `GuardianChanged` and `ProfileChanged`. `ResultTurned` has
the `result` `passing`, `failing` or `certain`. A certain result ends the vote.

## Functions

| Contract | For accounts | For reading |
| --- | --- | --- |
| `con_dao_power` | `lock`, `unlock`, `cancel_unlock`, `withdraw`, `delegate` | `get_account`, `list_members`, `past_power`, `past_total`, `total_power` |
| a DAO | `propose`, `vote`, `execute`, `cancel` | `get_dao`, `get_proposal`, `list_proposals`, `list_ballots`, `get_voter` |
| `con_dao_factory` | `create_dao` | `get_creation`, `list_daos` |

Only the DAO itself can call `change_rules`, `change_guardian` and `change_profile`.
`con_dao_power.set_seats` sets seats for the contract that calls it, and nobody else.

Votes are kept in books. `lock-<token>` belongs to everyone who locks that token, so
one lock counts in every DAO that votes with it. `seat-<contract>` belongs to one DAO.

Anyone can deploy a contract that looks like a DAO. `get_creation` returns a record
only for DAOs made by the factory.

## Costs

`uv run python scripts/measure_chi.py` prints the cost of every action. At the time of
writing: creating a DAO about 25,000 chi, a proposal 1,800, a vote 1,550 no matter how
many have voted, locking 857. Add 250 to a simulated cost: a vote that turns the result
costs up to 190 more, and the first transaction in a block that asks for the time pays
for writing it down.
