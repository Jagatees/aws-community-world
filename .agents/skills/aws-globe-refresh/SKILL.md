---
name: aws-globe-refresh
description: Refresh or audit the seven AWS Globe community directories in Jagatees/aws-community-world. Verify monthly arrivals, NEW badges, source coverage, map locations and deployed data. Use for directory updates, not globe rendering or the frozen 2026 recap.
---

# AWS Globe monthly refresh

Run from the repository root. Verify the origin belongs to Jagatees/aws-community-world before changing anything. Keep the news workflow and do not add scheduled GitHub workflows.

## Select the requested action

- **Audit** is read-only. Use it for verification questions or an unspecified action. Compare the requested revision with its documented original baseline and check production. Never scrape into tracked files, create branches, commit or publish during an audit.
- **Refresh** runs the steps below. Only the scheduled monthly task or an explicit push request authorizes pushing the monthly branch. No PR, merge, production deployment, social post or external upload without separate permission.
- **After deployment** verify production against the approved revision. Report branch, remote and live status separately.

## Freeze the starting point

Inspect Git status, branch, remote tips and the monthly report in docs. Preserve user edits. Use a clean isolated checkout for writes. Start community-refresh-<month>-<year> from current origin/main using the lowercase English month, or safely continue the existing monthly branch. Never reset or force-push. Record the full pre-refresh SHA in docs/monthly-community-refresh-YYYY-MM-01.md before scraping. On retries recover that same SHA from the report, even after partial commits. Stop if it is ambiguous. Never use today's HEAD as a substitute for a historical baseline.

Set COMMUNITY_DATA_BASELINE_REF to that SHA in the process running npm run update:community-data. Check that the command covers both Builder Center and recognition. If tooling is missing inspect community-refresh-january-2027 for relevant scripts. Repair selectors, pagination or search before trusting results.

## Check the sources independently

Record URLs, time, pages or cursors, raw counts and distinct identities. Check source totals or independently enumerate results to the last page. Compare identities and aliases, not just counts. Check each addition against the source and review every disappearance. Reject truncated, repeated, blocked or incomplete responses. Investigate unusual growth or drops against prior reports and explain them with evidence before accepting.

- Use live AWS Builder Center pages for Heroes, Community Builders, User Groups and Student Builder Groups. Verify supplements and group leaders separately.
- Check the full AWS partner directory for AWS Ambassadors.
- For Golden Jackets use explicit recipient statements in official AWS biographies and Golden Jackets Brazil member and alumni lists. Label alumni and exclude aspirants.
- For Kiro Ambassadors use official Kiro material and explicit verifiable public role disclosures. State that public coverage is partial.

Preserve IDs, verified metadata, leader identities and coordinates at unchanged locations. Resolve aliases within each directory. Retain unverified removals and document them separately. Never guess profile details or coordinates. Count each directory independently. Clear stale NEW flags and mark only IDs absent from that directory at the original SHA. Keep archived recaps unchanged.

## Verify before pushing

Run node <skill-directory>/scripts/verify.mjs <original-SHA> from the candidate checkout, resolving the script relative to this SKILL.md. It compares working files with Git. For historical audits use a clean copy of the requested revision. Inspect all warnings, including unmapped additions. Zero-zero means unknown. Investigate removals, changed IDs, duplicates, bad badges or shifted coordinates before proceeding. Do not silence a failing check by moving the baseline.

Run npm run test:globe, npm run test:recognition, npm run build and git diff --check. Inspect desktop and mobile with the project browser tests and targeted checks. Compare all seven tab counts and NEW filters to the audit. Check clusters, marker placement, growth history, profile links, home and splash totals. Separate unmapped entries from map counts. Verify unchanged news scheduling and review the full diff. If a required check fails or cannot run, report the blocker and withhold the push.

Write a plain-language monthly report with baseline SHA, sources, before/after totals, arrivals, retained missing records, verified removals, unmapped counts, duplicate checks, anomalies, coverage limits and test results. Stage only related files. For authorized pushes commit to the monthly branch and compare git ls-remote origin refs/heads/<branch> with the local commit.

## Verify production

Check https://awsglobe.com/ without stale caches. Compare deployed IDs and NEW flags per directory to the approved revision, then inspect mobile and desktop totals and representative markers. Check the actual deployed assets or data, never infer release from a Git push. If the branch awaits approval, label it pending deployment. If deployed data differs, list discrepancies and report production unverified. Never deploy to resolve a mismatch without permission.

## Monthly deliverables

For scheduled refreshes prepare positive LinkedIn and X drafts with totals and additions per category. Name new Heroes and User Groups when short, summarize large student cohorts and use verified handles only. Keep X under 280 characters or use two posts. Describe arrivals as newly visible in the monthly branch.

When arrivals exist run npm run video:community or the equivalent renderer. Produce local captioned MP4s for X, LinkedIn, YouTube and Shorts with verified newcomers, group locations and the New this month view. Use project assets and authorized original audio. Keep files outside Git, inspect frames and playback, and provide review links. With zero arrivals skip clips and report that result. Never post.
