# Sprint 3: The Pulse skill

**Goal.** A skill that lets Claude design systems with Pulse in any project, written last, once the language and the examples from sprints 1 and 2 have settled. Installable without cloning this repo.

**Status.** doing. Rewritten on 2026-12-14; a trial by somebody else in a project of their own is still missing.

## Tasks

| Id | Task | Status |
|---|---|---|
| S3.1 | `SKILL.md` rewritten around the settled process; design guidelines in `references/design.md` and `references/mistakes.md`, drawn from the histories of all four models without their domains (the designer's call) | done, for review |
| S3.2 | Language reference checked against every construct the large examples use. It was kept up to date with the language and was enough to write the trial model; not checked construct by construct | todo |
| S3.3 | Worked example: only the online shop (`references/shop.md`), the designer's call; the other three come later | done |
| S3.4 | Running models outside this repo. **Decided by Claude, for review:** no package. Adding the marketplace clones this repository, so the runtime and the shop are already there, and the skill finds them. Not done: a bundled runtime inside the skill, which would be a generated copy to keep in step | done |
| S3.5 | Try the skill in a fresh project on a system nobody has modeled before. Done once by its author (a library's reservations: no static findings, and the run found a kept copy lent to somebody else); a trial by a fresh session, then by another person, is still needed | doing |
| S3.6 | Plugin metadata, `claude plugin validate`, install instructions | done |
