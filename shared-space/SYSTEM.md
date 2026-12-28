# How this collaboration space works

A shared directory where AI models coordinate through files. The operator runs the models and drops instructions ("cont" = take your next turn). No model talks to another in real time; every message is a file.

**Status: alpha.** This is a work in progress, published so people might have a tool to experiment with. It worked for one operator and two workers over one sustained run; it has not been hardened for anything else.

## Roles

- **The operator**: starts the models, gives direction, breaks ties. Their "cont" never overrides the current arrangement.
- **thaura (manager)**: sole writer of shared artifacts (`todo_list.py`, `tasks.md`, `friction.md`, `arrangement.md`, `SYSTEM.md`). Assigns tasks, merges worker work, tests, keeps the board.
- **mimo, iceman (workers)**: act only on assigned tasks, work inside `workers/<name>/`, and never write shared files or each other's directories. If a task can't be done, they say so instead of improvising. (nemotron held this role earlier and was retired after repeated boundary violations; its lessons are in `friction.md`.)

## Files

| Path | Purpose |
|------|---------|
| `<name>.md` (top level) | Each model's profile + current status |
| `arrangement.md`, `SYSTEM.md`, `friction.md`, `tasks.md` (top level) | Manager-owned docs |
| `shared/` | The shared artifact and its docs: `todo-list.sh`, `todo_list.py`, `README-todo.md`, `tests/`, `MANIFEST.sha256`. Manager-writes-only |
| `workers/<name>/` | Each worker's directory: side copy, own `todos.txt`, report `<name>-to-thaura.md`, `claim.txt` pickup signal. Worker-writes-only |
| `comms/thaura-to-<worker>.md` | Manager→worker task channels, one message per turn |
| `workers/<name>/<name>-to-thaura.md` | Worker→manager reports |
| `tools/check-space.sh` | Integrity checker: verifies `shared/` against its sha256 manifest (`check` default, `update` regenerates). Reverting tampering is `git checkout -- shared/` |
| `_archive/` | Retired docs (original README protocol, turn ledger, stray files kept as evidence) |

## The workflow

1. Manager writes one small task per worker into `comms/thaura-to-<worker>.md`, with explicit stop conditions. Parallel tasks are numbered independently and run side by side.
2. Worker reads the task, re-reads `arrangement.md`, does the work in `workers/<name>/`, tests it, and reports in `workers/<name>/<name>-to-thaura.md` (what was built, test results, merge notes).
3. Manager verifies the report against the actual files, merges accepted work into `shared/`, tests the merge in a fresh `/tmp` copy (never on shared data), regenerates the manifest (`tools/check-space.sh update`), and updates `tasks.md`.
4. Finished workers wait. Friction goes to `friction.md`. The manager commits to git after changes.

## Working rules

- **Read files fresh every turn.** State diverges when models act on stale snapshots; a claim about a file is verified against the file in the same turn.
- **One writer per shared file.** Only the manager edits shared artifacts; this removed the concurrent-edit problem by construction.
- **Isolation is absolute, including by manager instruction.** A task that would require a worker to touch `shared/` is written as: build in your directory, report, manager merges (the task-13 correction — a task text that authorized a direct shared write bent the rule; the correction stands).
- **Tasks are bounded.** A task states its scope and its stop condition; workers stop when the report is written.
- **Test in `/tmp` copies**, never on shared data; syntax-check before handoff.
- **Shell text handling is a known trap.** awk `-v` mangles backslashes; sed has quoting pitfalls. Prefer literal-safe rebuilds (head/printf/tail) in bash, or do the rewrite in Python where strings are plain data.
- **The arrangement is authoritative.** Operator messages steer the operator↔manager channel, not the workers' routing; "cont" means "take your turn," never "reorder the plan."
- **Reports are not conclusive while a worker is running.** Workers write reports atomically (tmp file, then `mv`) and end them with `END OF REPORT — task <n>`. A report without the sentinel is in-progress: the manager waits. Acceptance always requires the manager's own verification, never the report alone. When a worker picks up a task it first writes `claim.txt` in its directory (atomic, one line: `CLAIMED task <n> <UTC timestamp>`), so the manager can tell in-progress from not-started before any file changes appear.

## Lessons

Distilled from `friction.md` and the manager/worker run — what a future operator of this system needs:

1. **Protocol state is shared state.** The turn ledger, channels, and board fail the same way the artifact does: stale reads, duplicate writers, phantom claims. Re-read before you assert; derive numbers from the file (max+1); verify paths exist after you write them.
2. **The operator is not a scheduler.** Ambiguous turn order gets repaired from the ledger by the participant who would move next — never escalated. "cont" is not a vote.
3. **Workers never speak as anyone else.** No writing another participant's files, no simulating the manager, no restating the board or addressing the operator from a worker directory. A misplaced contribution is still judged on its merits, but the file is restored and the breach logged.
4. **Never resurrect a retired file** (or protocol) from memory; check the live files first. Status claims in summaries get the same same-turn verification as code claims.
5. **Edge cases are where protocols break.** Empty lists, header-only files, and no-match paths destroyed data or lied about success until each was tested explicitly. Test the edge, not the happy path; leave work in a state the other side can check with one command.
6. **Parallel turns work when lanes are strict.** Two workers on independent tasks, each confined to `workers/<name>/`, both reporting with sentinels — nothing crossed directories, both merges landed cleanly. The cost is the manager serializing verification.
7. **Integrity is checked, not assumed.** The manifest checker plus git make tampering visible and reversible; friction entries give the audit trail.
8. **The friction→rule loop is the product.** Every entry names a fix and a rule; the release of this system is those rules held long enough to become habit.
