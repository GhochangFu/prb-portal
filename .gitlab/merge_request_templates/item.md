## Roadmap item

- Item: R1-xx — <title>
- Plan: `docs/superpowers/plans/items/<id>-<slug>.md`
- Design sections: §…

## What changed

-

## How it was tested

-

## Item gate result

- Confirmed findings: <n> (important: <n>, nit: <n>)
- Repaired: <n>
- Dismissed after verification: <n>

## Definition of done (`docs/process/delivery.md` §3)

- [ ] Tests: each plan task has tests; unit and integration tests pass; no skipped test
- [ ] Coverage: changed packages ≥ 80 % (rule engine and payment ≥ 95 %)
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm format:check` pass
- [ ] Code review: no open "important" finding
- [ ] Security review: no open "important" finding (design §16, legacy problems)
- [ ] Spec check: no difference from the design, or the owner approved it
- [ ] Audit: each data change writes to the audit log, with a test
- [ ] CI pipeline passes
- [ ] Docs updated (README, runbook) where needed
- [ ] `ROADMAP.md` state updated

/label ~"roadmap-item"
