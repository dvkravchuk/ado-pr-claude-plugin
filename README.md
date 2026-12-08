<div align="center">

# ado-pr-claude-plugin

**Azure DevOps pull requests, watched from Claude Code.**

A failed build, a merge conflict or a new review comment wakes Claude in the session that opened the PR.<br>
It fixes what it can, then brings you the change, the replies and the thread statuses to approve,<br>
or sends them itself with Auto-fix on.

[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-D97757)](#install)
[![Azure DevOps](https://img.shields.io/badge/Azure%20DevOps-pull%20requests-0078D4)](#requirements)

[Install](#install) · [Use](#use) · [Auto-fix](#auto-fix) · [Settings](#settings)

<img src="assets/band.png" alt="The PR watch row above the prompt, unfolded: each PR with its build and its review threads by status" width="820">

</div>

## What it does

- Reads the watched PRs with the Azure CLI every 5 minutes (configurable).
- Failed build validation: sends Claude the build's error lines and asks it to fix the cause.
- Merge conflict: asks Claude to merge the target branch and resolve it.
- New review comments: sends one short line per PR. Claude reads the comments with the `pull_request_status` tool, so a reviewer's text reaches it as tool output, not as a message in your name.
- Replies and thread statuses: Claude posts them with the `reply_to_threads` tool, one call per PR, through the same Azure CLI. No Azure DevOps MCP server is needed.
- Shows a row above the prompt: how many PRs, how many need attention or wait on a reviewer, when it last checked, Auto-fix on or off. Unfold it to see each PR with its builds and its review threads by status (active, pending, resolved, won't fix, closed), to switch Auto-fix, and to check right away with Refresh. A PR's link opens it in the browser.

  ![The PR watch row folded](assets/band-folded.png)

- In the Desktop app, moves the session between sidebar sections you made: waiting on review, Claude woken, all merged.
- Once every PR is merged: stops, files the session under your Done section and wakes Claude to say so, with your Extra instructions (to stop a dev environment, say). A PR closed without merging stops the watch too, and Claude is told.

## Requirements

- Claude Code (terminal or Desktop app).
- Azure CLI with the azure-devops extension, signed in:

```bash
az extension add --name azure-devops
```

```bash
az login
```

## Install

In Claude Code the plugin is named `ado-pr-watch`: that name is in the commands below, in its tools and in its settings.

At the prompt of a Claude Code terminal session:

```
/plugin install ado-pr-watch --marketplace dvkravchuk/ado-pr-claude-plugin
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```bash
claude plugin install ado-pr-watch --marketplace dvkravchuk/ado-pr-claude-plugin
```

In the Desktop app: click + next to the prompt box, then Plugins, Add marketplace with `dvkravchuk/ado-pr-claude-plugin`, then Add plugin.

## Use

Ask Claude to watch the PRs and give their URLs:

```
watch https://dev.azure.com/contoso/Shop/_git/web/pullrequest/123
```

Claude calls `watch_pull_requests`. After a fix is pushed it calls it again with no URLs, so the PRs count as waiting on review again; `stop: true` ends the watch. Ask "what about the PRs?" and Claude calls `pull_request_status` instead of polling. The watch belongs to the session and survives a restart. Claude Code asks before each `reply_to_threads` call, since it writes to Azure DevOps; allow the tool if you turn Auto-fix on.

## Auto-fix

Off by default: Claude fixes the code, then shows you a table with a row per review thread: what it changed, the reply it will post and the status it will set. It waits for your approval, then pushes, posts the replies and sets the statuses. On: the same without waiting, the table shown afterwards. Switch it per session with the button on the row above the prompt, or set the default in the settings.

![Claude's table for approval: each thread, the change, the reply and the status](assets/table.png)

Review comments and build logs are written by other people. With Auto-fix on, Claude acts on them without asking you, so keep it off where people you don't trust can comment.

## Settings

Set them in the Desktop app's plugin settings, or with `claude plugin configure ado-pr-watch@ado-pr-claude-plugin`.

| Setting | Default | What it does |
| --- | --- | --- |
| Check every (minutes) | 5 | How often the PRs are read, 1 to 60. |
| Auto-fix on new watches | off | Auto-fix for a newly started watch. |
| Review comments | short replies; Resolved on a fixed thread, Pending on a question | How Claude answers review comments and sets their thread statuses, in your words. Empty leaves the statuses alone. |
| Sidebar section while waiting on review | empty | Desktop app: the section the session goes to once its PRs are watched. |
| Sidebar section when Claude is woken | empty | Desktop app: where it goes on a failed build, a conflict or a new comment. |
| Sidebar section once all are merged | empty | Desktop app: where it goes when every PR is merged. |
| Extra instructions | empty | Added to every message that wakes Claude, for example which workflow or skill to follow. |
| Band row position | top | Where the row stands among other plugins' rows above the prompt: top, bottom, or loaded (load order). |
| Azure CLI python.exe (Windows) | empty | See Windows below. |

Thread statuses are set together with the replies. Sidebar sections have to exist already; an empty setting leaves the session where it is.

## Windows

On Windows `az` is a `.cmd` script a plugin can't start directly, so the plugin runs the Azure CLI's bundled Python instead: `%ProgramFiles%\Microsoft SDKs\Azure\CLI2\python.exe -IBm azure.cli`. If the CLI is installed somewhere else, set **Azure CLI python.exe (Windows)**. Failing both, it tries `cmd /d /c az`. This path is covered by tests but hasn't been tried on a Windows machine yet.

## Development

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

## License

MIT
