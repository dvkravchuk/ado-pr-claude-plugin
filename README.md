<div align="center">

# ado-pr-claude-plugin

**Azure DevOps pull requests, watched from Claude Code.**

A failed build, a merge conflict or a new review comment wakes Claude in the session that opened the PR.<br>
It fixes what it can, then brings you the change, the replies and the thread statuses to approve,<br>
or sends them itself with Auto-fix on.

[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-D97757)](#install)
[![Azure DevOps](https://img.shields.io/badge/Azure%20DevOps-pull%20requests-0078D4)](#requirements)

[Install](#install) · [Use](#use) · [Many sessions](#many-sessions) · [PBI and task](#pbi-and-task) · [Auto-fix](#auto-fix) · [Settings](#settings)

<img src="assets/band.png" alt="The PR watch row above the prompt, unfolded: each PR with its build and its review threads by status" width="820">

</div>

## What it does

- Reads the watched PRs with the Azure CLI every 5 minutes (configurable). One session reads them for all your sessions; see [Many sessions](#many-sessions).
- Failed build validation: sends Claude the build's error lines and asks it to fix the cause.
- Merge conflict: asks Claude to merge the target branch and resolve it.
- New review comments: sends one short line per PR. Claude reads the comments with the `pull_request_status` tool, so a reviewer's text reaches it as tool output, not as a message in your name.
- Replies and thread statuses: Claude posts them with the `reply_to_threads` tool, one call per PR, through the same Azure CLI. No Azure DevOps MCP server is needed.
- Shows a row above the prompt when something needs you: a failed build, a conflict, a comment without an answer, PRs that can't be read, or the end of the watch. `/pr-watch` shows it any other time, and hides it again. It says how many PRs, how many need attention or wait on a reviewer, when it last checked, Auto-fix on or off. Unfold it to see each PR with its builds and its review threads by status (active, pending, resolved, won't fix, closed), to switch Auto-fix, and to check right away with Refresh. A PR's link opens it in the browser.

  ![The PR watch row folded](assets/band-folded.png)

- Optionally shows the PBI the PRs are for and your task under it, in one row above the PRs: links to both and the task's state. The folded row leads with the task's state. See [PBI and task](#pbi-and-task).
- In the Desktop app, moves the session between sidebar sections you made: waiting on review, Claude woken, all merged.
- Once every PR is merged: stops, files the session under your Done section and wakes Claude to say so, with your Extra instructions (to stop a dev environment, say). A PR closed without merging stops the watch too, and Claude is told.

## Requirements

- Claude Code 2.1.333 or later (terminal or Desktop app).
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

## Many sessions

Each session watches its own PRs, but only one of them runs the Azure CLI: it reads the PRs of every session and leaves the results in the plugin's store on your computer. The others look there every 20 seconds and act on their own PRs only. If the polling session closes, another open one takes over within two minutes, one without a watch too.

In the Desktop app a stopped session is started again when its PRs have news: it gets a short message, then its own plugin sends the details. The message costs a short turn. If the session doesn't come back, it is tried three more times, then left until you open it. Archived sessions are not started, and neither are terminal ones: they catch up when you resume them.

With no session open nobody polls. The first one you open catches up for all.

Sessions left stopped since before version 1.14.0 join in once you open them.

## PBI and task

Give Claude the PBI too, or your task under it, as a link or an id:

```
watch https://dev.azure.com/contoso/Shop/_git/web/pullrequest/123 for https://dev.azure.com/contoso/Shop/_workitems/edit/1204
```

Claude passes it to `watch_pull_requests` as `workItem`. A task leads to its parent PBI. Under a PBI, your task is the one a watched PR is linked to, else the one assigned to the PRs' author that isn't a testing task. A development task (Activity: Development) is labeled Dev. Other tasks under the PBI, the QA one too, are not shown. With **PBI from PRs** on, the work item linked to the first PR is used and you don't need to name it.

**Board moves** moves your task on the board. Write the rules in your own words, for example:

```
PRs watched: In Review. Woken to fix review comments: In Progress, back to In Review once pushed. All merged: Ready For Testing.
```

Claude gets the rules with each event: the PRs are watched, Claude is woken to fix them, the fixes are pushed, all PRs are merged, or someone else moved the task (then Claude is woken for it). Claude sets the state with the `set_task_state` tool, which changes only the state, never the hours. With Auto-fix off it asks first. Name the task's states, not the board's columns; `pull_request_status` lists them. Leave Board moves empty and the task is never moved.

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
| Board moves | empty | When Claude moves your task on the board, in your words. Empty: never. See [PBI and task](#pbi-and-task). |
| PBI from PRs | off | Show the PBI and your task from the work item linked to the first PR, without naming them. |
| Extra instructions | empty | Added to every message that wakes Claude, for example which workflow or skill to follow. |
| Show the row | when needed | When the row is above the prompt: when needed, or always from the first watched PR on. |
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
