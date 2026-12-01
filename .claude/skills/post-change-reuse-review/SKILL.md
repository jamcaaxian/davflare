---
name: post-change-reuse-review
description: "Audit the current change for missed reuse, duplication, unnecessary abstractions, and avoidable new code, using repository-wide evidence. Use when explicitly asked for a post-change reuse or simplification review, a duplication audit, 复用审查, 重复造轮子检查, or 改动精简审查. Do not invoke merely because implementation finished or for a general correctness, security, performance, or UI review."
argument-hint: "Specify this task, staged changes, all uncommitted changes, a commit, or a target branch/baseline."
user-invocable: true
disable-model-invocation: false
---

# Post-Change Reuse & Simplification Review

## Purpose and Boundaries

Ask: **Did this change introduce more code, dependencies, abstractions, or concepts than necessary when existing behavior could be reused or minimally extended?**

**Review scope is the current change. Evidence scope is the entire repository.**

- Review after implementation or when explicitly requested. This is not a correctness certification or an automatic post-edit hook.
- The initial review is read-only. Do not edit source, tests, documentation, configuration, or generated files; stage changes; or publish PR comments. Return the report in chat.
- Do not run tests, builds, formatters, migrations, or dependency installation during the initial review. Inspect existing tests and use read-only semantic tools as evidence.
- Do not clean up unrelated code or report pre-existing problems unless this change directly expands or duplicates them.
- Repository constraints, architectural boundaries, and required approvals remain binding. A reuse recommendation does not authorize a new dependency, cross-layer import, billing change, or schema change.
- This skill supplies behavioral instructions, not a tool-permission sandbox. Use available tools; do not assume a particular MCP server, shell, language server, or subagent exists.
- Do not delegate by default. Delegation requires user or higher-priority instruction authorization and the same scope and read-only restrictions.

## 1. Establish the Exact Change

Start with the repository root, current revision, branch, and working-tree status. Read applicable existing `AGENTS.md`, `CLAUDE.md`, `REVIEW.md`, coding guidelines, path-specific instructions, and architecture decisions. Load only the guidance relevant to the changed paths; do not assume named files exist.

Record the review target, baseline, included paths or hunks, exclusions, and snapshot being reviewed. Use the user's explicit scope first:

| Requested scope         | Evidence to inspect                                                                                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Current task            | The known task-start snapshot or supplied baseline plus task-attributed paths/hunks. Compare with current contents.                                                                      |
| All uncommitted changes | `git diff`, `git diff --cached`, and `git ls-files --others --exclude-standard`; use `git diff HEAD` as the net tracked view. Inspect relevant untracked files separately.               |
| Staged changes only     | `git diff --cached`; read file contents from the index, not a different working-tree version.                                                                                            |
| Branch or PR            | Determine the actual target branch and reviewed head; compute their merge base and inspect `git diff <merge-base> <head>`. Exclude local uncommitted changes unless explicitly included. |
| Specific commit         | Inspect that commit against its parent. For a merge commit, confirm the intended parent or comparison.                                                                                   |
| Explicit baseline       | Resolve the supplied baseline and target, including whether the target is a commit, index, or working tree. Do not silently choose one.                                                  |

Use non-mutating Git commands such as `status`, `diff`, `show`, `ls-files`, and `merge-base`. For index or commit reviews, use `git show :path` or `git show <revision>:path` for surrounding code and repository evidence at that same snapshot. Do not silently use dirty or newer source as proof about an older change.

Important scope rules:

- "This task" is not automatically all dirty files. If unrelated changes are mixed in, identify the task-owned hunks from reliable context or ask the user. Never discard the other changes.
- Do not default to `HEAD~1`, `main`, `develop`, or an upstream branch without evidence that it is the intended baseline. A clean worktree does not authorize reviewing a previous commit.
- If staged and unstaged versions differ, label the snapshots and account for both when requested. Do not double-count the same responsibility or hide a staged change canceled only in the worktree.
- For a PR, use available read-only PR metadata to confirm the target and head. Do not post the report remotely unless separately authorized.
- Do not fetch, checkout, reset, clean, stash, or switch branches to manufacture a review baseline. If a required revision is unavailable, ask for a local baseline or supplied diff.
- Without Git, require an explicit before/after snapshot or a sufficiently complete supplied diff. If the introduced behavior cannot be identified, mark coverage `BLOCKED` rather than guessing.
- Inspect every added or modified production-code path. Read deleted code and surrounding unchanged code for behavioral context. Include changed tests, configuration, schemas, and dependency manifests when they introduce responsibilities or explain a contract.
- List generated, binary, vendor, or other excluded files with the reason. Inspect their source or manifest when relevant. Do not read secrets or ignored credentials merely to broaden coverage.

If the requested scope is clear and evidence is available, proceed without another confirmation. Ask only when ambiguity would change which code is reviewed.

## 2. Inventory Responsibilities

Identify newly introduced or materially changed responsibilities, grouping related symbols instead of performing a separate audit for every trivial constant.

Cover functions, methods, classes, components, hooks, services, utilities, abstractions, interfaces, types, schemas, data models, enums, constants, configuration keys, dependencies, validation, parsing, formatting, normalization, error handling, state, caches, and conditional workflows.

Maintain a compact working inventory:

| Changed locations | Responsibility and contract           | Candidate existing owner           | Evidence/searches              | Outcome                    |
| ----------------- | ------------------------------------- | ---------------------------------- | ------------------------------ | -------------------------- |
| Paths and symbols | Inputs, outputs, effects, constraints | Concrete location or not yet found | Queries, paths, tests, callers | Ladder level or unresolved |

Every meaningful responsibility needs an outcome, but multiple symbols may share one row. Do not treat a renamed or moved symbol as a new abstraction without checking its origin.

## 3. Search Before Judging

For each responsibility, start with its owner, siblings, and known extension points, then search across the repository. Nearby inspection alone is not sufficient to conclude that no reusable implementation exists.

Choose discriminating signals rather than mechanically running every search:

1. Exact/partial symbol names, synonyms, and domain terminology.
2. Imported APIs, call sequences, distinctive strings, error messages, constants, and configuration keys.
3. Input/output shapes, conditions, control flow, and state transitions.
4. Existing utility, shared, common, core, lib, package, service, hook, and component locations.
5. Tests for similar behavior and callers of candidate abstractions.

Use available repository text/file search and symbol/reference tools. `rg` is suitable when available; otherwise use the editor's search tools. `git grep` covers tracked content, so separately account for in-scope untracked implementations. Use AST search or clone detection only if already available; do not add tooling for this review.

Search efficiently:

- Batch related names and synonyms, then read promising matches with enough context to compare semantics.
- Exclude build caches, generated output, vendored dependencies, and secrets by default. Include specific excluded sources only when genuinely relevant and allowed.
- Follow concrete candidates through callers or tests until the overlap is confirmed or rejected.
- Stop searching a responsibility once its outcome is supported. If discriminating repository-wide searches find no candidate, record that limited result; do not claim mathematical proof of absence.
- Whole-repository evidence does not mean reading every file or auditing unrelated responsibilities. Other repositories, including historical reference repositories, are outside the default search boundary.
- Record enough query terms and search scopes to reproduce the search. Disclose unavailable tools, truncated results, inaccessible paths, or unresolved candidates.

Never claim duplication without locating concrete overlapping code. "This probably exists elsewhere" is not a finding.

## 4. Apply the Reuse Ladder

Evaluate these levels in order:

| Level                  | Decision                                                  | Required reasoning                                                                                                  |
| ---------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 0 - Delete             | Remove unnecessary new code entirely.                     | Existing behavior already provides the result, or the added code has no required observable effect.                 |
| 1 - Reuse              | Call or import an existing implementation directly.       | Its contract already satisfies the requirement and the dependency direction is valid.                               |
| 2 - Extend             | Minimally extend the existing owner.                      | A small, behavior-safe extension serves both actual use cases without distorting the contract.                      |
| 3 - Consolidate        | Unify the same responsibility with legitimate variations. | Prefer an existing canonical home; do not introduce a third shared abstraction when one existing owner is suitable. |
| 4 - New implementation | Keep the new implementation.                              | Levels 0-3 would change behavior, reduce clarity/cohesion, violate boundaries, or create inappropriate coupling.    |

New code is valid when it is the simplest correct design. Optimize for fewer concepts and clearer ownership, not fewer lines.

Before recommending reuse, compare the relevant inputs, outputs, defaults, errors, side effects, mutation, sync/async behavior, lifecycle, authorization, concurrency, transaction boundaries, caching, and caller guarantees. Check tests and real callers rather than inferring equivalence from similar names or shapes.

Reject apparent reuse when:

- Semantics differ materially or similarity is incidental.
- Separate application, package, process, domain, runtime, or trust boundaries intentionally separate the code.
- Reuse creates an invalid dependency direction or inappropriate coupling.
- Extending the candidate makes its contract incoherent.
- A shared abstraction has no real second consumer or would obscure straightforward code.
- A single-implementation interface represents a real boundary, even if it is not currently polymorphic.

Prefer duplicated trivial code to a bad abstraction. Keep a brief record of concrete false-positive candidates and why they were rejected.

## 5. Review on Three Axes

### Canonical Reuse / DRY

Check for reinvented helpers, copied or near-duplicate functions/components, hand-written replacements for available utilities, parallel types/schemas, repeated validation/parsing/formatting/mapping/normalization/retry/cache/error logic, recreated constants/registries, repeated workflows, and dependencies solving an already solved responsibility.

### Simplification

Check for wrappers without semantics, unnecessary layers, speculative extension points, generic machinery for hypothetical cases, redundant derived state, unnecessary caches, parameter sprawl, excessive branching/nesting, almost-identical branches, and defensive code for states already ruled out by a verified contract. Comments explaining complexity are a prompt to investigate, not proof of unnecessary code.

### Repository Fit

Check established conventions, canonical services/packages, configuration mechanisms, API shapes, and ownership. Flag parallel patterns or wrong-layer helpers only with concrete repository evidence. Do not use "AI-looking code" or personal style preferences as findings.

Consolidate findings before reporting. Remove duplicate and contradictory recommendations, choose the smallest coherent fix, and distinguish maintenance impact from confidence and implementation risk. Do not turn optional style preferences into blockers.

## 6. Evidence Contract and Report

Use the user's language. Lead with confirmed findings, ordered by concrete impact. Link workspace files with actual 1-based line numbers, for example `[src/example.ts:42](src/example.ts#L42)`. Never fabricate line numbers. If a link would open a different snapshot, state the reviewed revision/index and path explicitly instead of implying it opens the reviewed code.

For each finding:

```markdown
### [REUSE_EXISTING | EXTEND_EXISTING | CONSOLIDATE | DELETE | SIMPLIFY] Short title

**Changed:** path and line, reviewed snapshot
**Existing:** path and line, or N/A for purely local simplification
**Ladder:** 0 - Delete | 1 - Reuse | 2 - Extend | 3 - Consolidate | N/A - Local simplification
**Confidence:** high | medium
**Risk:** safe | careful | risky

**Problem:** The specific unnecessary responsibility or complexity introduced.
**Repository evidence:** Located implementation, convention, callers, or tests; say whether the candidate predates this change or was also introduced here.
**Semantic comparison:** Why the contracts sufficiently overlap, or the verified invariant supporting a local simplification; disclose differences and assumptions.
**Why this matters:** Concrete maintenance cost, divergent behavior, extra concepts, or architectural inconsistency.
**Smallest fix:** Minimal behavior-preserving change at the appropriate owner.
**Risks and checks:** Behavioral/architectural risks and the focused validation needed before applying the recommendation.
```

Reuse-related findings require both changed and existing locations, overlapping responsibility, semantic evidence, ladder level, smallest fix, risks, and confidence. Purely local `DELETE` or `SIMPLIFY` may use `Existing: N/A`, but still requires concrete local evidence. A second new implementation in the same change can be a duplicate; identify it as new, not pre-existing.

Low-confidence suspicions belong under open questions, not confirmed findings. `Risk: safe` describes the proposed change's expected impact, not proof that tests passed. Do not invent findings to fill the report.

After findings, report open questions/limitations and a compact summary:

- Scope: baseline, target, included/excluded paths or hunks, and snapshot.
- Coverage: `COMPLETE`, `PARTIAL`, or `BLOCKED`, with unreviewed responsibilities and reasons.
- New/materially changed abstractions and responsibility groups reviewed.
- Repository searches performed: useful query terms, search scopes, and decisive matches or no-match results.
- Confirmed reuse opportunities; rejected false-positive candidates and their reasons.
- Remaining justified new implementations and why Levels 0-3 do not fit.
- Verification: source/test inspection performed; tests/builds not run in this read-only review. Do not reuse stale results as current evidence.

Keep routine results concise; do not print an exhaustive symbol/search transcript. Expand supporting evidence when needed to justify a finding or when requested.

### Coverage and Final Verdict

`COMPLETE` means all in-scope paths and meaningful responsibilities were evaluated with adequate evidence. It does not mean every repository file was read or functional correctness was verified.

Issue a final verdict only for `COMPLETE` coverage. If `PARTIAL` or `BLOCKED`, withhold the final verdict, return any confirmed findings, and state exactly what is needed to finish. Never report `CLEAN` merely because the review was incomplete.

For complete reviews, use the first applicable verdict in this order. This ordering selects the needed action, not issue severity:

1. `CONSOLIDATE`: At least one confirmed Level 2 extension or Level 3 consolidation is needed.
2. `REUSE_REQUIRED`: Existing functionality should replace new implementation, including Level 1 reuse or Level 0 deletion because existing behavior already supplies the result.
3. `SIMPLIFY`: Only unnecessary local complexity or removable local code remains; no canonical implementation was missed.
4. `CLEAN`: No supported finding; the change is appropriately minimal and fits the repository.

An empty or documentation-only scope can be `CLEAN` with an explicit statement that no production-code candidates were present. Do not substitute another change to produce findings. Every verdict is limited to reuse and simplification, not merge readiness.

## 7. Separate, Authorized Fix Phase

Finish the initial report without edits. Ask the user which findings to fix, using the dialogue tool when available, and wait for explicit post-report authorization. A broad request to "review and fix" does not bypass this checkpoint.

Once authorized:

1. Recheck the selected paths and baseline for concurrent edits. Do not overwrite others' work or act on stale findings.
2. Apply only approved, high-confidence, behavior-preserving fixes first. Obtain any repository-required approvals; stop if the proposed fix requires a wider scope or changed contract.
3. After the first substantive edit, immediately run the cheapest relevant behavior check or focused test before further edits. Then run applicable type, lint, and build gates for the touched scope. Do not use auto-fix commands to modify unrelated code.
4. Inspect the resulting diff, confirm duplication or complexity actually decreased, and verify no new ownership or dependency problem appeared.
5. Rerun this audit against the updated scoped change after substantial edits. Do not recursively launch audits or repeatedly refactor without a new concrete finding.
6. Report fixes, actual validation results, and remaining gaps. Never commit, push, deploy, change a live database, or introduce dependencies without the required authorization.

## Example Requests

- `/post-change-reuse-review review only this task; ask if its hunks cannot be separated from other uncommitted work`
- `/post-change-reuse-review review all staged changes, using index contents`
- `/post-change-reuse-review compare HEAD with the merge base of the confirmed target branch develop`
- `请对这次改动做复用审查，只给报告，检查是否重复造轮子。`
