# Custom answer options — post-launch TODO

Backlog: **T28**. Status: accepted for the post-launch TODO backlog; not implemented and not an initial-release gate.

Keep YES/NO for the initial release. Later introduce a separate Choose between two options type alongside YES/NO, allowing the author to supply exactly two short plain-text answers. Do not replace YES/NO or migrate existing ballots automatically.

Requirements:
- Trial a source-label limit around 40 Unicode graphemes; reject empty, duplicate and punctuation-only options. Review semantic overlap, loaded wording and unjustified false trade-offs.
- Provide Skip without counting it as either answer. Give both answers equal visual prominence; never truncate away meaning. Validate narrow screens, large text, RTL and screen-reader labels.
- Moderate and translate the question and both answers together as one versioned ballot across visible languages. Check negation, distinctness and comparable meaning. Provider scores/back translations alone do not prove correctness.
- Freeze the ballot before public upvoting. Material changes require fresh review and must not silently inherit community support. Reactivation retains support only for an unchanged question and options.
- Store votes against canonical option IDs, never label text or screen position. If order is randomized, keep it stable while reading/submitting and preserve correct server mapping.
- Preserve exact ballot versions and answer labels with finalized results, receipts, public share cards and PDFs. Extend existing action/CAPTCHA/attestation binding and database validation to cover the ballot version and selected option.
- Retain one logical votes table; no per-question tables. Preserve existing account/device uniqueness, idempotency and midnight finalization protections.
- My Pulse may compare participation and per-question majority alignment. Do not aggregate unrelated Option A/B answers into a misleading distribution chart.

Validation before rollout:
Run a controlled beta comparing authoring completion, moderation rejection, answer time, skips/abandonment, ambiguity/bias reports, translation corrections, sharing/participation and answer-order effects. Include overlapping alternatives, malicious/biased labels, neither-answer cases, long translations, stale versions, reactivation and midnight races. The prior review was scenario-based, not a live user experiment or capacity benchmark. Adopt both formats only if benefits justify the extra complexity.
