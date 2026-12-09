---
name: phase
description: Run one phase of the storefront refactor from REFACTOR_PLAN.md
argument-hint: "[phase-number]"
disable-model-invocation: true
---

Read REFACTOR_PLAN.md, including the Audit findings section.

Do PHASE $ARGUMENTS only. Do not start the next phase.

Rules for this run:
- Stop at the end of the phase and wait for approval.
- Do not commit. I commit after I have tested.
- If the phase looks like it will produce a diff too large to review in one
  sitting, stop and propose splitting it before writing any code.

When the phase is done, report in this order:
1. What changed, in plain language.
2. Anything you did differently from the plan, and why.
3. Whether the admin panel is unaffected (confirm explicitly).
4. A manual test checklist for me, covering: phone width ~390px, desktop,
   light and dark mode, at least two seasonal themes, a cold load and an SPA
   navigation, and the service worker version in Cache Storage.
5. These exact commands for me to run afterwards:

   git add -A && git commit -m "<message you suggest>"
   git push

6. A reminder that a commit is not a deploy: I must push, wait for Vercel,
   then reload the live site and confirm the change is actually visible
   before moving on.