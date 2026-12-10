# AGENTS.md

Instructions for AI coding agents that read `AGENTS.md` (Codex, Cursor, Copilot's coding agent,
Jules and others). Claude Code reads `CLAUDE.md` and GitHub Copilot reads
`.github/copilot-instructions.md`; all three lead to the same rules.

**Before doing anything else, read `.github/copilot-instructions.md` in full.** It is this
repo's canonical guide. Then read `CLAUDE.md`: any notes in it beyond its import line apply to
every agent, not only Claude. To change the rules, edit `.github/copilot-instructions.md`, not
this file.

**Workspace rules.** This repo is normally cloned inside the Kinnectd workspace folder
([Kinnectd/kinnectd-workspace](https://github.com/Kinnectd/kinnectd-workspace)). If
`../AGENTS.md` exists, read it too: it holds the cross-repo rules. In short: notes and docs
about this service go in this repo's `docs/` through a PR; never leave generated files loose in
the repo; member data, credentials and key material never go in a repo at all.
