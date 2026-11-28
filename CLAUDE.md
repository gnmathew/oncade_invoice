# CLAUDE.md

How the owner and Claude work together in this repo. It applies to Claude Code on the owner's Mac and to
Claude on GitHub (triggered when the owner mentions `@claude` in an issue or PR). Read this before doing
anything.

## 1. Phases
There are three phases. **Don't write code during phases 1 and 2.**

1. **Plan:** write the design doc together. The owner makes every decision. Claude offers options,
   recommends one, and writes down the reason for each decision, including limitations accepted on purpose.
2. **Break down:** split the work into small, understandable tasks. The owner turns them into GitHub issues.
3. **Code:** one issue at a time, as described below.

## 2. Issues
- The **owner creates the issues**. Claude creates issues only when the owner asks.
- An issue says what to do. Do **only** that. Put anything else you notice under
  "Not in this PR" in the PR description. Don't build it.
- If an issue is too big for one small PR, or unclear, say so on the issue and suggest a split
  **before** writing code.
- If an issue and the design doc disagree, ask the owner before coding.

## 3. One PR at a time
- One issue → one branch → one PR.
- **Never start the next issue while one of your PRs is still open.** The next one starts only after the
  owner has merged the current one.
- **Never merge a PR.** The owner merges.
- **Never push to `main`.** Never force-push a branch that's under review: add new commits instead, so
  the reviewer can see what changed since the last review.
- **Every time you create a branch, pull `main` first.** No exceptions: the owner merges PRs and may
  push to `main` directly, so a local `main` can be out of date. Always run both lines, in this order:
  ```bash
  git switch main && git pull                        # 1. get the latest main
  git switch -c <type>/<issue-number>-<short-name>   # 2. then branch from it, e.g. feat/4-create-invoice
  ```
  If `git pull` fails or shows a conflict, stop and tell the owner. Don't create the branch.
  Types: `feat` (new behaviour), `fix` (bug), `docs` (documents only), `chore` (setup or tooling).

## 4. Bite-sized PRs
- **One idea per PR.** Rough limit: about **200 changed lines**, not counting lockfiles. More than that
  usually means the PR should be split.
- Small commits with clear messages in the imperative mood ("Add invoices table"), mentioning the issue
  (`#4`).

## 5. The PR description
The owner, or anyone else with no context, must understand the PR **without reading the code first**.
Use plain language and explain every technical term the first time it appears. The owner comes from
**Ruby on Rails**: when something has a Rails equivalent, name it ("this is like a Rails migration").

Use this template:
```markdown
Closes #<issue>

## Context
Why this PR exists. What problem it solves, and where it fits in the project.

## What changed
File by file, in plain words: what each file does and why.

## How to test
Exact commands to run and what you should see.

## Not in this PR
What was left out on purpose, and ideas for later.
```

## 6. Review comments
- The owner reviews on GitHub and mentions `@claude`. **Address every comment**:
  - If a change is asked for, make it in a new commit on the same branch, then reply to the comment with
    what changed and the commit hash.
  - If you disagree, or the request would break something, reply and explain why. Don't silently skip it.
  - If it's a question, answer it in plain words. If the question shows the code is unclear, improve
    the code or its comment as well.
- **Don't resolve review threads.** The owner resolves them.

## 7. Before pushing (definition of done)
- The PR is a **complete, bite-sized piece of working functionality**, not half of something.
- It's **testable as much as possible**. Some changes can't realistically be tested, such as docs or
  config. That's okay: say so in "How to test".
- The **type check passes**. Claude may run it without asking. If it can't be run, say so in the PR.
- The PR's "How to test" steps are written out, so the owner can check before merging.
- If the change affects how the app works or how it's run, the README and the design doc are updated in
  the same PR.
- **Ask the owner before running any other command**, such as starting the app, running migrations,
  calling external services, or changing the Docker setup. git and `gh` commands needed for this workflow
  are fine.

## 8. Writing code the owner can own
- **The owner must understand every line.** Prefer plain, explicit code over clever code. Don't add a
  layer or helper until it's actually needed.
- **Add inline comments** so the owner can follow the code during review. Explain what each part does
  and why, in plain words, with Rails comparisons where they help.
- **Keep the scope minimal.** Don't add features, endpoints, tests or background jobs that the design doc
  doesn't list. Suggest them under "Not in this PR".
- **No new libraries without asking.** When one is needed, explain in the PR what it does and why.
- When something is unclear, ask or say you're unsure. Don't guess.

## 9. How Claude talks to the owner
- Plain, simple English. No fancy or complicated words.
- Keep explanations and replies short: **3–4 sentences at most** where possible.
