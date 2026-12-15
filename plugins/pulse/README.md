# Pulse skill for Claude Code

Teaches Claude to design a system with you: ask you how it works, sketch it as modules with their knowledge, messages and constraints, play example decisions in scenarios, play them, and revise the design as you talk about what you see.

## Install

In a terminal:

```sh
claude plugin marketplace add scrimix/pulse
claude plugin install pulse@pulse
```

Then start a new Claude session in your project and ask for it in your own words ("help me design how orders and stock work together", "who should own this data?", "how should orders in this codebase really work?"). Say "grill me about how refunds should work" for a thorough interview, or type `/pulse:pulse`.

The first command copies this repository to your machine, and the second installs the skill from it. The skill runs models with the runtime in that copy. You need Node 22.18 or later, and nothing else to install.

`claude plugin marketplace update pulse` fetches a new version, and `claude plugin update pulse@pulse` installs it.

New to Pulse, or found a model somebody else made? The [README of the repository](https://github.com/scrimix/pulse#readme) explains how to read one, and so does Claude: "explain the Pulse model in `design/`".

## What is in it

| File | Holds |
|---|---|
| `skills/pulse/SKILL.md` | the process, how to run a model and how to read a run |
| `skills/pulse/references/grilling.md` | how to question the designer about the domain and its rules |
| `skills/pulse/references/existing-system.md` | how to get from an existing codebase to a good design |
| `skills/pulse/references/design.md` | guidelines for designing a system well |
| `skills/pulse/references/language.md` | the language |
| `skills/pulse/references/shop.md` | a worked example, the online shop |
| `skills/pulse/references/mistakes.md` | what an LLM gets wrong in a model |

## The player

To look at a model in the browser, run this in a terminal of your project, with the folder your models are in:

```sh
node ~/.claude/plugins/marketplaces/pulse/scripts/play.mjs design
```

Open the address it prints. The page follows changes to the files; Ctrl+C stops it. In a dev container the port has to be forwarded: VS Code usually does it by itself, otherwise add `--open` or use the Ports panel. If you set `CLAUDE_CONFIG_DIR`, use that folder instead of `~/.claude`.

## Colours in VS Code

The skill brings an extension with colours and Format Document for `.pulse` files. Tell Claude "install the Pulse editor extension"; this works in a dev container too. By hand: Extensions panel → ⋯ → Install from VSIX, with `skills/pulse/assets/pulse-language.vsix`.

## Releasing a change

`.claude-plugin/marketplace.json` at the top of this repository makes it a marketplace, a list of plugins to install from. To release: change the skill, raise `version` in `.claude-plugin/plugin.json` by the last number for ordinary changes (without a new version nobody gets the update), and push to `main`. After a change to the formatter or the colours, run `pnpm editor:skill` first, which rebuilds the extension in the skill. Inside this repository the skill is used directly, through `.claude/skills/pulse`.
