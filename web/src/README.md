# src

## Purpose

The website: React and TypeScript, plain CSS, no server of its own.

## Contents

- `main.tsx` starts the site; `pages.tsx` lists every page and its address.
- `routes/` has one file per page.
- `components/` has the shared parts. `parts.tsx` holds the small ones, `votes.tsx`
  everything that draws votes, `Shell.tsx` what surrounds each page.
- `lib/` has everything without markup:
  - `chain.ts` reads the chain and turns answers into the types of `types.ts`.
  - `hooks.ts` connects those reads to the pages, and `useSend` sends calls.
  - `send.ts` sends one call through the wallet and puts errors into words.
  - `proposal.ts` works out where a proposal stands at any moment.
  - `actions.ts` says in words what a call does; `draft.ts` builds calls from forms.
  - `rules.ts`, `create.ts`, `amount.ts`, `address.ts`, `time.ts` hold the rest.
- `styles/base.css` has the design tokens and shared parts, `styles/pages.css` the pages.

## Notes

- Amounts are decimal text. Never turn one into a JavaScript number to compare or send it.
- `proposal.ts` follows the same rules as `contracts/con_dao.py`, and its tests use the
  same cases. Change both together.
- Describe a call in words only if it is known exactly. Everything else is shown as the
  plain call, so nothing can pose as something harmless.
- For is green, against is hatched, abstain is grey. Red means a problem, or that the
  visitor has to act. Motion shows a change and is off for people who ask for less.
- `pages.test.tsx` opens the real pages with a stand-in node and wallet.
