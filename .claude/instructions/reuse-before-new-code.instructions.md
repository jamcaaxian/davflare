---
name: Reuse Before New Code
description: "Before introducing code, search for an existing implementation or canonical extension point and preserve repository boundaries."
applyTo: "**"
---

# Reuse Before New Code

- Before introducing a new abstraction, helper, service, component, type, dependency, or utility, search the repository for an existing implementation or canonical extension point.
- Start with the owning module and nearby callers, then use a discriminating repository-wide search for the same responsibility. Compare semantics, side effects, and dependency direction, not just names. Keep this search proportional to the change; stop once there is enough evidence to choose an implementation and a focused check.
- Prefer reuse or minimal extension when it preserves cohesion and architectural boundaries. Do not distort a well-scoped contract, cross application/domain boundaries, or create a shared abstraction without real consumers merely to reduce duplicate lines.
- New code is valid when reuse would change behavior, create inappropriate coupling, or add complexity. Choose the simplest correct design and keep ownership clear.
- Respect repository-specific dependency approvals, protected code, and behavioral constraints. This rule does not authorize unrelated cleanup or broader changes.
- For an explicitly requested post-change reuse/simplification audit, load `post-change-reuse-review` when available. Do not run that full audit after every edit or merely because implementation is complete. Its initial report is read-only; fixes require separate authorization after the report.
