# Yueban IDE security reporting

Report issues in this personal edition privately to the maintainer of [hewenyu/orca](https://github.com/hewenyu/orca). Use the repository’s private reporting option if it is enabled. Do not post secrets, transcripts, local configuration or an exploit in a public issue.

Include the commit, operating system, affected feature, observed behavior and the smallest safe reproduction using a disposable project. Remove paths, identifiers and credentials from logs before sharing.

## Local trust boundaries

Yueban IDE runs Git, GitHub CLI, terminals, coding tools and plugins under the local OS user. Use a trusted checkout and review `.orca/team.json` and the launch arguments before starting a run. The two-layer rule applies to IDE dispatch and messaging. Shell commands, repository hooks, native subagents and plugin code run with their own permissions. A worktree separates working files and does not provide an OS sandbox.

The installed app uses a separate data directory. Local session records can contain private project material. Keep credentials in the relevant CLI or OS credential store. The app does not offer a sign-in or a cloud account recovery service.
