# Pulse skill for Claude Code

Teaches Claude the Pulse process. Sketch a system as modules with owned knowledge, messages and constraints, play example decisions in scenarios, run them, and revise the design from what breaks. The skill holds the process, the language reference and worked examples, so it works in any project.

## Install in another project (no clone)

```
/plugin marketplace add <owner>/pulse        # this repository on GitHub, or a local path to it
/plugin install pulse@pulse
```

`/plugin marketplace update pulse` picks up new versions. To use it without the plugin system, copy `skills/pulse/` into `~/.claude/skills/pulse/` (all your projects) or into a project's `.claude/skills/pulse/`.

## Running models

Writing models needs nothing. Running them needs the Pulse runtime, which is in this repository, with Node 22.18 or later and no install step. Point `PULSE_HOME` at a checkout:

```sh
node "$PULSE_HOME/scripts/run-scenario.mjs" path/to/scenarios/x.pulse --all --brief
```

Without a runtime, Claude writes and reviews the model and says that it was not run.
