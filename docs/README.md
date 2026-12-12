# Mergeletter docs

Source of truth for how Mergeletter is built. Code follows these docs. If code and docs disagree, fix one of them in the same PR.

| Doc | What it decides |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Product scope, stack, session model, data model, environments, costs |
| [SECURITY_RULES.md](SECURITY_RULES.md) | **Rule doc 1**: secrets, rate limits, authorisation, headers, AI, supply chain, agents, incidents |
| [LOGIN_RULES.md](LOGIN_RULES.md) | **Rule doc 2**: cookies-only sessions, password policy + leak check, TOTP, email OTP, reset, recovery |
| [DATA_RULES.md](DATA_RULES.md) | **Rule doc 3**: inventory, retention, residency, deletion, sub-processors |
| [THREAT_MAP.md](THREAT_MAP.md) | **Rule doc 4**: threats → mitigations → tests |
| [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md) | **Rule doc 5**: launch blockers with evidence |
| [TESTING.md](TESTING.md) | CI, agentic review, 100-sign-up load test, triage agent, alerting |
| [DESIGN_SPEC.md](DESIGN_SPEC.md) | Motion rules, the 13 interactions, depth, concentric radius |
| [ACCESSIBILITY.md](ACCESSIBILITY.md) | WCAG 2.2 AA rules and testing |
| [COMPLIANCE.md](COMPLIANCE.md) | UK law register, cookie decision, claims policy, licensing, risks |
| [legal/](legal/) | Draft privacy, terms, cookies, refunds, form consent (solicitor review required) |

**Phase status:** Phase 1 (docs) ✅ in review → Phase 2 (build) → Phase 3 (load test + proof).
