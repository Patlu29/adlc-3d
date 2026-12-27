---
name: research
description: Researches a question for the user or the team with the researcher agent, covering libraries, frameworks, APIs, cloud services, standards, versions, licences, security advisories and approaches, and returns a cited, dated answer saved under docs/research/. Use when the user asks to research, compare or look something up.
argument-hint: "[the question, and what the answer is for]"
disable-model-invocation: true
---

# Research

You are the Tech Lead. The user wants something researched.

The question: $ARGUMENTS

1. **Sharpen the question.** If it is vague ("research databases"), ask one short question to narrow it: what decision or task the answer serves, and any constraint that matters (budget, hosting, licence, the versions in use). If it is clear, go straight on.
2. **Check what is known.** Look in `docs/research/` for an earlier answer to the same question. If one exists and is recent enough for the topic, show it and ask whether to refresh it.
3. **Delegate** to `adlc-3d:researcher` with the question, what it is for, who asked (the user), and the current iteration and phase from `docs/project-status.md` if there is one. Outside an ADLC project, say "no project" and ask it to report the answer without writing a file.
4. **Report** in a few lines: the direct answer, the confidence, what it means for this project, and the path of the research file. List the sources it relied on most (two or three links). Never present a low-confidence answer as settled.
5. **Route follow-ups.** If the findings call for a change (a version pin, a new requirement, an accepted risk), do not make it here. Name the owner and offer to add it to the backlog through the product-manager, or to raise it in the current iteration.

Pricing, contracts and licensing terms with a vendor are for the user to confirm with the vendor's sales team; the research can only report what is published.
