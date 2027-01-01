---
name: deploy-v10
description: Deploy the V10 validation site to its dedicated Cloudflare Pages test project. Use when asked to publish or deploy the V10 app.
---

# Deploy the V10 validation site

This procedure deploys only the V10 test site at `loeil-de-chris-v10-test.pages.dev`. It is not a production deployment.

## Before pushing

- Inspect the current branch, worktree, and target branch history. Preserve unrelated changes and never force-push.
- Stage only the files intended for this task. Do not commit service-role keys, `SPONTANEOUS_INGRESS_KEY`, Cloudflare tokens, or other secrets.
- The deployment branch is `v10-photos-spontanees`. Compare it with the intended source branch before updating it; deploying an older branch can replace the test site with older code.
- The GitHub Actions workflow `.github/workflows/v10-pages.yml` deploys on pushes to that branch. It runs server and browser checks, builds the validation assets, and verifies the published site and signed gateway.

## Deployment requirements

The workflow expects the `v10-pages-test` GitHub environment to provide `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`, plus an encrypted `SPONTANEOUS_INGRESS_KEY` on the test Pages project. The matching Supabase Edge Function secret must also be configured. Never print or copy secret values into the repository.

The build generates `spontaneous-config.js` for the validation project; local configuration edits to that file are not necessarily included in the deployment artifact. Check `scripts/build-v10-validation.py` and the workflow before claiming a local-only change was deployed.

## Verify publication

After an authorized push, inspect the matching GitHub Actions run and wait for it to succeed. Confirm the published assets and `/spontaneous-access` gateway checks passed before reporting the deployment complete. If the workflow fails or required secrets are missing, stop and report the failure rather than attempting a manual or production deployment.
