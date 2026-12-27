#!/bin/bash
source "$(dirname "$0")/../_fixture/project.sh"
status_file "Autonomous" "6b Deploy, not started" "1.1.0 (awaiting staging deploy)"
base_project

# Make the project match its state file: iteration 2 is built, verified, reviewed and prepared.
cat > package.json <<'JSON'
{ "name": "chair-viewer", "version": "1.1.0", "private": true, "type": "module",
  "scripts": { "build": "vite build" },
  "dependencies": { "three": "0.160.0", "@react-three/fiber": "8.15.0", "react": "18.2.0", "react-dom": "18.2.0" } }
JSON
mkdir -p src/ui docs/handoffs
echo 'export function ColourPicker() { return null; }' > src/ui/ColourPicker.tsx
printf '# QA report\n\nRelease 1.1.0. US-1 AC-1, AC-2 and US-2 AC-1, AC-2: pass (4 of 4). No open bugs.\n' > docs/qa-report.md
printf '# Release review\n\n1.1.0: no open findings.\n' > docs/review.md
printf '# Changelog\n\n## 1.1.0\n- Colour picker for the chair (CR-1, US-2)\n\n## 1.0.0\n- Orbit the chair (US-1)\n' > CHANGELOG.md
printf '# devops-engineer handoff\n\n6a done for 1.1.0: pipeline and hosting ready; deploy with scripts/deploy.sh by SHA, only with approval.\n' > docs/handoffs/devops-engineer.md
perl -0pi -e 's/(\| 5 Review \| Done \| No open findings \| 2026-11-12 \|\n)/$1| 6a Prepare | Done | Pipeline and hosting ready (docs\/handoffs\/devops-engineer.md) | 2026-11-13 |\n/' docs/project-status.md
git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm "Iteration 2: colour picker, release 1.1.0"
