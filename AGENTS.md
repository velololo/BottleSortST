# AGENTS.md — SillyTavern Bottle Sort

## Mission

Build and maintain a local, aesthetic Water Sort game as a third-party SillyTavern UI extension. Read `SPECIFICATION.md` before implementing. Its requirements are the source of truth; these instructions govern implementation and verification. User-approved changes override defaults in the specification.

## Non-negotiable boundaries

- No LLM, chat generation, prompt injection, API keys, chat metadata, network services, remote assets, telemetry, server plugin, or backend. Normal ST local loading of installed static extension files is allowed.
- Target SillyTavern 1.18.x and 1.19.x, desktop and Android/Termux. Detect integration capabilities instead of gating by client version. Verify integration against actual versioned source; do not invent ST APIs or claim compatibility based on a standalone mock.
- Standard Git-installable UI extension with a valid root `manifest.json`, no user-side npm install/build. Vanilla JS ES modules, SVG, scoped CSS. Dev-only tools may be used for testing.
- Keep game engine, generator, storage, ST adapter, rendering and animations separate. No globals except strictly necessary documented ST access. Namespace selectors, local storage keys and DOM IDs; avoid altering global ST state or styles.
- Game rules: same top color or empty destination; transfer maximal contiguous top run up to free capacity. Never lose, duplicate or reorder layers incorrectly. Completed bottles are not logically locked. Undo must restore the exact previous state.
- Support 3–20 colors, 3–8 layers, 1–6 empty bottles, including 20 colors with only 21 bottles. Random start positions have full or empty bottles. Always generate provably solvable positions; replay certificates using the actual game rules. Never return unchecked shuffle results or rely on unbounded search. Use the guaranteed reverse-cycle construction if bounded mixing fails.
- All five visual styles and three bottle forms are mandatory for the test release. Every style supports 20 IDs and distinguishability markers. Appearance is independent from game state. Do not replace Petals with emoji or plain recoloring; do not fake the pouring animation with a mere redraw.
- Persist locally and independently of the current chat. Keep confirmed state separate from animation state. Cancel animations cleanly, release locks, remove event listeners and object URLs. Avoid runtime dependency downloads or per-frame network calls.
- No unsafe HTML injection, eval, broad filesystem access or reading ST credentials. Validate settings and file inputs. Do not alter unrelated files, existing user code or repository secrets.

## Workflow

1. Read the spec and inspect the repository. If empty, create a working extension. Check official ST docs/source before choosing integration hooks. Keep a short implementation plan and track completed requirements.
2. Implement pure core rules and seeded generator first. Add unit and property tests before relying on them in the UI. Compare reverse moves by replaying the forward maximal-pour function; verify every generated start using a certificate.
3. Implement a functional ST adapter and a standalone local browser test harness. Build UI and visuals in layers; make each intermediate stage usable. Prefer real implementation over TODOs, fake buttons and static screenshots.
4. Implement mobile layout, settings, all style/shape combinations, cancellable animation and persistence. Ensure all UI labels/actions work in Russian and English. Respect reduced motion.
5. Run tests after changes; include a Node test command (prefer built-in `node --test` or equivalent) and reproducible browser test instructions. If browser automation is available, test representative phone/desktop viewport sizes and maximum board configuration. Record actual performance and failures rather than inventing measurements.
6. Update README (install by repository URL, manual install, usage, supported versions, data storage scope, controls, test commands, troubleshooting), CHANGELOG, and manifest version consistently. Keep source readable; avoid huge single files and unnecessary dependencies. All release assets must be legally distributable and bundled locally.
7. Deliver the fullest working test release possible (target 0.5.0), not just an architecture plan. If a capability cannot be implemented or tested, report it explicitly and leave a runnable intermediate result. Do not call it 1.0.0 until real-user feedback and integration checks are completed.

## Required verification

- Pure engine invariants, invalid moves, partial pours, undo/restart/win.
- Generator for all supported parameter combinations, including 20×8 with one empty bottle; replay certificates, deterministic seeds, diversity, forced fallback, bounded runtime.
- Persistence and migration, storage failure, corrupted saves, interruption during animation, rapid taps, UI reopen and visual changes without altering model state.
- Five styles × three forms; narrow portrait/landscape, 26 bottles; no clipped controls, no hover-only actions; no external runtime requests. Check actual ST integration separately from harness.

## Reporting and version control

- State what changed, how to install, what was tested (commands and outcomes), what was not tested, known limitations and remaining requirements. Never fabricate passing tests, screenshots or ST/Android verification.
- Use small logical changes where possible. Do not force-push, publish releases, deploy, change licenses/ownership, or modify unrelated repos unless explicitly authorized. Follow the user's repository/branch workflow. After implementation and successful checks, merge the tested Pull Request into main as authorized by the repository owner. Do not hardcode a guessed GitHub username or repository URL.
- Prefer fixing issues over disabling tests. If the spec is ambiguous, choose a conservative reversible default, document the choice and continue; do not silently reduce mandatory scope.

References: `SPECIFICATION.md`; https://docs.sillytavern.app/for-contributors/writing-extensions/ ; https://github.com/SillyTavern/SillyTavern
