---
title: Coding agents
summary: Answer Claude Code and Codex in the notch when they ask to run something, and see when they are done.
section: Guides
order: 40
---

A coding agent stops and asks before it runs a command, usually when you are looking at something else. With two lines in the agent's settings the question comes up in the island, with **Deny** and **Allow once**.

## Set it up

You need the `inkbead` command. **Settings › API** installs it, under **Command line**. Then open **Settings › Integrations** and press **Install…** beside the agent. You see every line that it adds before you agree.

The same in a terminal:

```sh terminal="y"
inkbead hook install claude-code
```

```text
…/.claude/settings.json

…
Make this change? [y/N] y
Done.
```

For Codex, write `codex` instead. It skips a new hook until you trust it: type `/hooks` in Codex.

| Agent | The file |
|---|---|
| Claude Code | `~/.claude/settings.json`, or `settings.json` in `$CLAUDE_CONFIG_DIR` |
| Codex | `~/.codex/hooks.json`, or `hooks.json` in `$CODEX_HOME` |

With `--project` the lines go into the same file in the folder where you are, so they count for one project only. All other lines of the file stay as they are, and a copy of the file as it was is kept beside it.

These are the lines for Claude Code:

```sh
cat ~/.claude/settings.json
```

```text
{
  "hooks": {
    "PermissionRequest": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "inkbead ask --hook claude-code --timeout 90",
            "timeout": 100
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "inkbead push --hook claude-code"
          }
        ]
      }
    ]
  }
}
```

## What you see

**A question.** The card shows all of what you allow, the reason that the agent gives, and the two buttons. **Allow once** allows this one thing. It changes no setting of the agent, and the next command is a new question. Codex asks like this about commands only, Claude Code about all its tools:

| The agent wants to | The card shows |
|---|---|
| Run a command | The command exactly as it will run. When that is not in the project's folder, the folder comes first: `~/Documents $ rm -rf build`. Codex does not say which folder is the project's, so there it always does |
| Write a file | The file, then each line that goes into it after a `+` |
| Edit a file | The file, then each line that goes out after a `-` and each line that comes in after a `+` |
| Read a file | The file |
| Fetch a web page | The address, and what the agent wants to know from it |
| Use any other tool | Everything the tool is given, as JSON |

Characters that draw nothing, or that look like a space and are none, are written as their code, such as `\u{200b}`. So are letters from other alphabets that pass for Latin ones, such as a Cyrillic а in `apple.com`, and any letter outside a to z in the host of an address.

**The end.** When the agent has finished its turn, a card says Done with the beginning of its last message.

If you do not answer within 90 seconds, or if you dismiss the card, the agent asks in the terminal as it always did. The same happens when the app is not running. Nothing is ever allowed because nobody answered.

Some questions always stay in the terminal, because a small card cannot show them whole:

- Anything that has more than 500 characters or 6 lines, or takes more than 8 lines in the card at the largest text size. That is about 320 characters without a line break. Spaces count too
- Text with letters that are written from right to left
- A command that is to run outside the agent's sandbox, or in the background
- An edit that replaces a text everywhere in a file, and any edit of a notebook
- A plan to agree to, or a question with other answers than yes and no

While you are presenting, the command and the buttons are hidden.

## Try it without an agent

The agent gives the hook some JSON and reads its answer. You can do the same:

```sh tap="allow"
echo '{"session_id": "demo", "tool_name": "Bash", "tool_input": {"command": "npm test", "description": "Run the tests"}}' \
  | inkbead ask --hook claude-code
```

```text
{"hookSpecificOutput":{"decision":{"behavior":"allow"},"hookEventName":"PermissionRequest"}}
```

If this prints nothing, nobody pressed a button. If no card came up at all, look at [Troubleshooting](troubleshooting.md).

## When Claude Code waits for you

Claude Code has one more hook, for the moment when it waits for something else than a permission. Add it to the same file by hand, beside `Stop`:

```json kind="none"
{
  "hooks": {
    "Notification": [
      {"hooks": [{"type": "command", "command": "inkbead push --hook claude-code"}]}
    ]
  }
}
```

The card then says Waiting for you:

```sh
echo '{"session_id": "demo", "hook_event_name": "Notification", "message": "Claude is waiting for your input"}' \
  | inkbead push --hook claude-code
inkbead list
```

```text
ID            SOURCE  STATE         …
cc-demo-done  cli     needs_action  …
…
```

## Take it away

**Remove…** in **Settings › Integrations**, or:

```sh terminal="y"
inkbead hook uninstall claude-code
```

Only the lines that the app has added go.

## Other agents and tools

Whatever can run a command before it acts can ask with `inkbead ask`, and go on only if the exit code is 0. [Buttons and questions](buttons-and-questions.md) shows how. For a long job that an agent starts, `inkbead run` shows how far it is: [Quick start](quick-start.md).
