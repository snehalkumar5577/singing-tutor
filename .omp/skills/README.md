# Project skills

Curated third-party agent skills used to design, review, and harden Singing Tutor. Pulled from GitHub on 2026-12-21; each folder keeps its upstream license.

| Skill | Source | Stars | License | Role |
| --- | --- | --- | --- | --- |
| `impeccable` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) @ `cd6468b` | 129k | Apache-2.0 | UI/UX critique, audit, polish, responsive adaptation of an existing interface |
| `frontend-design` | [anthropics/skills](https://github.com/anthropics/skills) @ `c82f95b` | 210k | Apache-2.0 | Distinctive visual direction, typography, restraint, anti-template review |
| `frontend-ui-engineering` | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) @ `6d9652e` | 126k | MIT | Production UI engineering: component structure, state, accessibility, performance |
| `accessibility-engineering` | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) @ `6d9652e` | 126k | MIT | WCAG 2.2 AA audit and remediation (axe-core + manual checks) |
| `mobile-native` | [emilkowalski/skills](https://github.com/emilkowalski/skills) @ `82d613b` | 67k | MIT | Mobile browser compatibility: touch, hover, safe areas, `dvh`, tap feedback, input zoom |
| `ui-ux-pro-max` | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) @ `52f80ca` | 166k | MIT | Searchable UI/UX guidance for mobile touch, accessibility, layout, and stack checks |

## Evaluated but not installed

- **Hallmark** (`Nutlope/hallmark`, 71k, MIT) - aimed at new pages/landing screens; its own instructions say not to use it on an existing design unless named.
- **Taste Skill** (`Leonxlnx/taste-skill`, 131k, MIT) - greenfield art direction with a Claude `Stop` hook and local scripts; too heavy for refining an existing tool.
- **Vercel agent-skills** (`vercel-labs/agent-skills`, 36k) - useful checklists, but the repo ships no license file; avoided vendoring.
- **Intopia accessibility** (61 stars) - strong specialist, but Addy Osmani's MIT accessibility skill has broader adoption and an axe-core workflow.
- **mobile-web-ui-ux-skill** (0 stars) - not popular enough to trust over `mobile-native`.

## Usage

Skills are project-local: OMP discovers them from `.omp/skills/<name>/SKILL.md`. They are guidance only; application code stays dependency-free and follows the project's own architecture and invariants.
