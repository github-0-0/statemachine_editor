# Monophonic refactor plan: amendments (22 December 2026)

These override `monophonic_refactor_plan.pdf`.

## Changes
- **Code export is removed.** Drop `exportJava()`, the Code JSON preview/copy, `src/core/export.js`
  and the export coercion fix. `.mono.json` project import/export stays.
- Trigger chaining stays. How chains compile to code is undecided until an export is designed again.
- Saves made by the old `t.js` need a converter (Phase 5). New saves use a separate storage key.

## Status
| Area | State |
|---|---|
| Phase 0 graph fixes and modules | Done, except the template trigger and old property fixes, which Phases 2–3 replace |
| ID-keyed store | States, triggers, basic subsystems and sensors. Substate and trigger templates |
| Phase 2 hardware and TalonFX config | Done: CAN bus, followers, config subset, reset, copy/paste, duplicate warnings. The subset has no remote-sensor field, so no remote sensor selector. Per-follower overrides are later work |
| Inspector | States and custom triggers. Edge details to do |
| Template triggers | Done. |
| Project rename, duplicate, metadata | To do |
