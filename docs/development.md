[Overview](../README.md) · **Development and AI** · [Feedback for Oncade](oncade-feedback.md)

# Development and AI

How this project was built: a human-in-the-loop workflow where **Claude Code** (an AI coding agent) did most of the planning help, coding and testing, and I made every decision and approved every change.

**Contents:** [The workflow](#the-workflow) · [How AI was used](#how-ai-was-used) · [What worked](#what-worked) · [What didn't](#what-didnt)

---

## The workflow

```mermaid
flowchart LR
    A["1. Context and rules<br/>docs + CLAUDE.md"] --> B["2. Plan<br/>design doc"]
    B --> C["3. Break down<br/>GitHub issues"]
    C --> D["4. Implement<br/>AI: branch + PR"]
    D --> E{"5. Review<br/>human"}
    E -->|"comments<br/>(@claude)"| D
    E -->|"approve"| F["6. Merge<br/>human"]
    F -->|"next issue"| D
```

1. **Context and rules.** I gave the AI Oncade's API docs, the exercise brief and my own constraints. I wrote down how we work together in [`CLAUDE.md`](../CLAUDE.md), which the AI reads before doing anything. The main rules:
   - No code during planning.
   - One issue → one branch → one small PR (about 200 changed lines). The next one starts only after I merge the current one.
   - The AI never merges, never pushes to `main`, and asks before running anything beyond the type check and git.
   - Every PR description is readable by someone with no context: Context, What changed, How to test, Not in this PR, with Rails comparisons (my background).
   - Every review comment gets a commit or a reply.
   - Code I can own: plain code, inline comments, no new libraries without asking.
2. **Plan.** Together we wrote a design doc. The AI offered options and a recommendation; I made the decisions, and each one was written down with its reason (14 in the end). The doc covers the architecture, the database, the data flow with every error case, and the known limitations.
3. **Break down.** We split the work into phases (setup → orders → create & send → webhooks → cancel → wrap-up) of small tasks. Each task became a GitHub issue with everything needed to build it. Open decisions were marked in the issue and settled before coding.
4. **Implement.** For each issue, the AI branched from the latest `main`, wrote the code, tested it, and opened a PR.
5. **Review (human in the loop).** I reviewed every PR on GitHub, asked questions or requested changes by mentioning `@claude`, and the AI answered with a new commit or a reply.
6. **Merge.** Only I merged. Then the next issue started.

**In numbers:** 13 issues (1 dropped when the scope changed), 16 merged PRs, 42 commits on `main` (before this page).

## How AI was used

| Step | What the AI did | What I did |
|---|---|---|
| Planning | Read Oncade's docs, summarized the APIs, drafted diagrams and options, explained trade-offs | Chose the stack, the scope and every design decision |
| Breaking down | Drafted the tasks and wrote the GitHub issues | Chose what goes in each phase; asked for and approved each issue |
| Coding | Wrote all the code, with inline comments and Rails comparisons | Reviewe Code |
| Testing | Ran the type check, and tested each change in Docker: a **fake Oncade server** for error cases (timeouts, 5xx, idempotency conflicts, races), **signed webhooks** built inside the container so the secret was never printed, and **headless Chrome** for the pages | Tested against the **real** Oncade test environment: real invoices, emails, payments marked by hand, cancels and webhooks |
| PRs and review | Wrote the PR descriptions; answered every review comment with a commit or a reply | Reviewed, asked questions, requested changes, merged |
| Docs | Kept the design doc, the issues and the README in sync with each decision | Decided what stays and what goes |

## What worked

- **Creating a design document:** 
    Writing down every decision. A proper Spec document or design doc is necessary where details and specifications are well defined into bite size pieces so AI could digest and implement it properly. The AI should offer options; the human decides, in small steps.
- **Treat Claude like another Engineer:** 
    During planning, when something was unclear, I asked Claude for suggestions and brainstormed ideas with it. I reviewed Claude's work on GitHub and treated the code like a teammate's, where we both have the context, instead of as my own. That made the changes less overwhelming and offloaded the tedious parts.
- **Involving AI in the whole process:** 
    Because the AI took part in every step, it always had the full context: what's happening in the project, what changed, and what's new.
- **Small bite-sized changes, one at a time:** 
    Each PR was one idea I could read in one sitting. Merging before starting the next one kept `main` always working.
- **Creating Hard rules in `CLAUDE.md`:** 
    The AI followed the workflow without being reminded: branching from the latest `main`, PR template, stopping to ask when something was unclear.
- **Creating PR descriptions written for someone with no context:** 
    Reviewers should be able to tell what was changed and what is the PR trying to do just by reading its descriptions and title. This makes reviewing code easier and faster.
- **Testing without touching real data or secrets:** 
    A fake Oncade inside the container made it easy to test timeouts, 5xx, 409/422 idempotency responses and webhook races, which are hard to cause with the real API.
- **Decisions kept in sync:** 
    When I changed my mind, the issue was updated with the old line struck out, and the design doc was updated too. Since design doc serves as the source of truth for you and AI.

## What didn't

- **Trying to one-shot the project:** 
      An earlier version was built quickly from one big design doc with all the plans and design choices. The AI couldn't build everything properly in one shot. Given a huge amount of requirements at once, it tends to take shortcuts.
- **Using AI only as a tool:** 
      Trying to write the code in my head while Claude did the actual coding without having proper context and resouces just added mental load and innaccuary with the responses. What helped was feeding it the design document and reviewing its code on GitHub, like a PR from a teammate
- **Not giving definite rules to follow**
      Without giving it enough rules to follow it tends to follow its default settings which breaks the workflow and project standards. Imagine having a teammate who develops in its own set of rules opposite from how your team works, it just leads to inefficiency and repetition.
- **Delegating everything to AI and assuming it is correct** 
      AI tends to create a huge chunk of changes untested and unverified that leads to buggy features. These bugs can easily be missed by humans. PR reviews are neccessary since this will give Humans a context of what's currently changed in the project and the opportunity to correct them.
