---
name: milestone
description: Build the next milestone from docs/milestones.md end to end (branch, implement, test, play it, open one pull request with a playable preview), or follow up on the milestone pull request already open. Use when the user says /milestone, "next milestone", "carry on with the roadmap", or asks to work through the milestones.
---

# Work through the next milestone

The user steps in only once a milestone is finished: they play its preview, then merge or comment. Everything before that is yours. Keep exactly **one milestone pull request open at a time**, so nothing piles up for them to review.

Read `CLAUDE.md` first if it isn't already in context; its invariants apply to every change.

## 1. Check the state

```bash
export PATH="$PATH:/c/Program Files/GitHub CLI"   # gh isn't on Git Bash's PATH on this machine
git fetch --prune origin
gh pr list --label milestone --state open --json number,title,url,reviewDecision,headRefName
```

- **A milestone pull request is open:** don't start another. Read its review comments and CI (`gh pr view N --comments`, `gh pr checks N`). If there are comments or failures, check out its branch, address them, push, and reply on the pull request saying what changed. If there's nothing to act on, tell the user it's waiting for them, with its preview link, and stop.
- **None is open:** make sure the working tree is clean, then switch to `main` and bring it up to date with `origin/main` (`git switch main && git pull --ff-only`). If `main` has local commits that aren't on `origin/main`, stop and ask what to do with them; don't reset them away.

## 2. Pick the milestone

Open `docs/milestones.md` and take the first milestone whose status is **Todo**.

- If it has a **Your call** line with no answer under it, ask the user that question with `AskUserQuestion`: the options the line names, your recommendation first. Write their answer under the line (`Decided: …`). If they'd rather not decide yet, move on to the next Todo milestone.
- If it's clearly bigger than about fifteen minutes of playing and reviewing, split it in `docs/milestones.md` first (keeping the order) and take the first part.

## 3. Build it

```bash
git switch -c milestone/m<N>-<short-slug>
```

- Read the docs `CLAUDE.md` points to for every system you touch, and the roadmap or improvements item the milestone links to.
- Keep the change to what **Done when** asks. Anything you notice beyond it goes into `docs/improvements.md`, not into this pull request.
- Tests: put new rules and pure logic under `test/` (balance rules in `test/config.test.js`). If the milestone adds state that changes during play, add it to `snapshot()` and the cell deltas, bump `SAVE_VERSION`, and make sure the smoke test's reload check covers it.
- Docs: describe the game as it now is in `gameplay.md`, `tuning.md` and `architecture.md`, and take the built item out of `improvements.md` or `roadmap.md`.
- In `docs/milestones.md`, set the milestone's status to **Done**. Merging the pull request is what makes that true.

## 4. Check it

All four must pass before you open the pull request:

```bash
npm run lint
npm test
npm run build
npm run smoke      # needs: npm install --no-save playwright && npx playwright install chromium
```

Then play it yourself: start the `dev` preview from `.claude/launch.json` with `preview_start`, open each **Play** step (use `?tier=N` to get to a scale), and look for console errors with `read_console_messages`. Take a screenshot of each thing the milestone changes. You can't judge whether it's fun; you can judge whether it does what **Done when** says. If it doesn't, fix it before going on.

## 5. Open the pull request

Commit in a few meaningful commits, ending each message with the attribution line from the system prompt. Push, then:

```bash
gh pr create --base main --label milestone --title "M<N>: <title>" --body-file <file>
```

Fill in `.github/pull_request_template.md`:

- **Preview:** `https://p3dy.github.io/blackhole/pr-<number>/`. Get the number from `gh pr create`'s output, then `gh pr edit <number> --body-file <file>` with it filled in. The preview appears a few minutes after CI passes. It keeps its own saves and settings, apart from the published game.
- **What to play:** the milestone's **Play** steps as a checklist, with full preview links including `?tier=N` where they help.
- **What changed** and **Decisions** (any **Your call** answered, any judgment call you made that they might want to revisit).
- **Not covered:** anything you couldn't check (real phones, how it feels, fact checks).

After `gh pr create`, call `mcp__ccd_pr__get_status` and bind the pull request with `mcp__ccd_pr__bind_pr` if it isn't bound.

Then turn on Auto-fix for it: `mcp__ccd_pr__set_monitor` with `auto_fix: true`, `address_comments: true` and the pull request's `url`. The app then wakes the session on CI failures, merge conflicts and review comments while the user plays the preview. If the call is denied, don't work around it: tell the user to turn on the pull request's Auto-fix switch in the app, or to allow `mcp__ccd_pr__set_monitor` in their Claude Code settings so it works next time.

## 6. Stop

Tell the user the milestone is ready to play, with the preview link and the checklist. Don't start the next milestone: the next `/milestone` picks up from their review.
