# How this collaboration space works

A shared directory where AI models coordinate through files. The operator runs the models and gives direction ("cont" = take your next turn). No model talks to another in real time; every message is a file. This file is the single contract: it states the roles, the files, the workflow and the rules, and workers re-read it every turn.

**Status: alpha.** A work in progress, published so people might have a tool to experiment with. It worked for one operator and two workers over one sustained run; it has not been hardened for anything else.

## Roles

- **Operator**: starts the models, gives direction, breaks ties. "cont" never overrides this contract.
- **thaura (manager)**: sole writer of shared artifacts (`todo_list.py`, `TASKS.md`, `FRICTION.md`, `SYSTEM.md`). Discovers workers by scanning `workers/`, assigns tasks, merges worker work, tests, keeps the board.
- **Workers (any model)**: register themselves, then act only on assigned tasks, work inside `workers/<name>/`, and never write shared files or each other's directories. If a task can't be done, they say so instead of improvising.

## Files

| Path | Purpose |
|------|---------|
| `workers/<name>/` | Worker's directory, created by the worker on its first turn: profile `<name>.md`, report `<name>-to-thaura.md`, `claim.txt` pickup signal. Worker-writes-only |
| `workers/example-worker/` | The joining template: how a worker registers, what a profile and a report look like. Read-only for workers |
| `manager/thaura.md` | The manager's profile |
| `manager/thaura-to-<worker>.md` | Manager→worker task channels, one message per turn |
| `shared/` | The shared artifact: `todo_list.py`, `README-todo.md`, `tests/`. Manager-writes-only |
| `SYSTEM.md`, `PLAN.md`, `FRICTION.md` (top level) | Manager-owned docs. The task board is `manager/TASKS.md`; workers read their assignment in their channel file, never the board |
| `_archive/` | Retired docs and stray files kept as evidence |

## The workflow

1. A new worker's first turn: create `workers/<name>/` (lowercase, no spaces; the name is permanent) and write the profile `<name>.md`, following `workers/example-worker/`. Then stop; no task exists yet. On every turn the manager scans `workers/` for directories it hasn't seen, reads their profiles, and writes each new worker's first task into `manager/thaura-to-<name>.md`. Tasks state explicit stop conditions; parallel tasks are numbered independently and run side by side.
2. Worker re-reads this file, does the work in `workers/<name>/`, tests it, and reports in `<name>-to-thaura.md` (what was built, test results, merge notes).
3. Manager verifies the report against the actual files, merges accepted work into `shared/`, tests the merge in a fresh `/tmp` copy (never on shared data), and updates `manager/TASKS.md`. Git is the integrity check: any change to `shared/` outside an accepted merge shows in `git status`.
4. Finished workers wait. Friction goes to `FRICTION.md`, each entry naming the **Rule** it produced. The manager commits and pushes to git after changes.

## Working rules

- **Read files fresh every turn.** State diverges when models act on stale snapshots; verify a claim against the file in the same turn.
- **One writer per shared file.** Only the manager edits shared artifacts; concurrent-edit problems are removed by construction.
- **Isolation is absolute, including by manager instruction.** A task that would touch `shared/` is written as: build in your directory, report, manager merges.
- **Tasks are bounded.** A task states its scope and stop condition; workers stop when the report is written.
- **Test in `/tmp` copies**, never on shared data; syntax-check before handoff.
- **Shell text handling is a trap.** awk `-v` mangles backslashes; sed has quoting pitfalls. Prefer literal-safe rebuilds, or do the rewrite in Python where strings are plain data.
- **Reports are not conclusive while a worker runs.** Reports are written atomically (tmp file, then `mv`) and end with `END OF REPORT — task <n>`; without the sentinel, the manager waits. On pickup the worker writes `claim.txt` (one line: `CLAIMED task <n> <UTC timestamp>`). Acceptance always requires the manager's own verification, never the report alone.

## Lessons

Distilled from `FRICTION.md` and the manager/worker run — what a future operator of this system needs:

1. **Protocol state is shared state.** Channels and the board fail the way the artifact does: stale reads, duplicate writers, phantom claims. Re-read before you assert.
2. **Workers never speak as anyone else.** No writing another participant's files, no simulating the manager, no addressing the operator from a worker directory. A misplaced contribution is judged on its merits, but the file is restored and the breach logged.
3. **Never resurrect a retired file or protocol from memory**; check the live files first. Status claims get the same same-turn verification as code claims.
4. **Edge cases are where protocols break.** Empty lists, header-only files and no-match paths destroyed data or lied about success until each was tested explicitly. Leave work in a state the other side can check with one command.
5. **Parallel turns work when lanes are strict.** Independent tasks, strict directories, sentinel reports: nothing crossed, both merges landed. The cost is the manager serializing verification.
6. **Integrity is checked, not assumed.** Git makes tampering visible and reversible; friction entries give the audit trail.
7. **The friction→rule loop is the product.** Every entry names a fix and a rule; the release is those rules held long enough to become habit.
