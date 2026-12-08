# CP-PL-PDE-01H-UAT.1 — Genuine identity preparation

The existing operator header is synthetic audit attribution. This increment adds a provider verification and enrollment adapter and a complete operation inventory; it intentionally does not register a hosted guard or change any existing API route. It does not enable hosted commercial access, issue provider sessions, activate infrastructure, or modify operational users. The release preflight remains blocked on genuine identity activation.

## Proposed provider contract

Use a dedicated Supabase Auth instance, subject to approved isolated provider configuration. Supabase documents getUser(jwt) as server-verified user retrieval (https://supabase.com/docs/reference/javascript/auth-getuser). The adapter calls the corresponding configured project's HTTPS /auth/v1/user endpoint with the actual bearer token and a publishable key. Local JWT decoding is only a reject-fast consistency check; provider validation is mandatory. Explicitly bind the verified issuer and subject to an existing active local user and current active local role. Do not trust email matching, provider metadata, browser actor selection, or provider role labels.

Server-only settings: PLPDE_AUTH_PROVIDER_URL (HTTPS origin), PLPDE_AUTH_PUBLISHABLE_KEY (publishable key only), PLPDE_AUTH_SUBJECT_MAP (one-to-one JSON array of subject/userId UUIDs). No secret values or real identities are committed. Configuration-based enrollment is appropriate for the limited isolated UAT roster; ongoing enrollment operations and provider session revocation policy need separate qualification. Provider rejection, expiry, anonymous sessions, mismatched subjects and unavailable identity records fail closed. Do not enable synthetic costing in hosted environments. A provider token must be acquired by an ordinary supported sign-in flow, not fabricated.

## Operation reconciliation

The static inventory enumerates all 155 existing OpenAPI operations, 134 paths, and the existing four roles. The test checks exact method, path and operation ID coverage. It is a proposed hosted policy, not an activated authorization layer. Ordinary procurement retrieval and RFQ capability discovery remain available as certified; read projections must still be enforced in services. Engineering note-only edits and saved-view ownership need transactional field/ownership enforcement. Review project-manager and user-management mutations, notification ownership, document ownership, response projections and the operator-selection UI. Production RFQ and quotation delivery remain deferred. Existing synthetic CI paths are unchanged.

## Remaining activation

1. Select approved isolated host, provider, private storage and database; confirm cost separately.
2. Implement a supported browser sign-in/sign-out session lifecycle, trusted request guard and server-derived actor attribution; eliminate trust in selectable actor headers for hosted requests.
3. Connect the inventory to actual controller operations, implement conditional rules and verify no unclassified routes or protected financial fields can escape. Verify genuine Admin, Sales, Engineer and Viewer sessions and token expiry/revocation behavior.
4. Preserve the existing disposable CI mode and qualified handover behavior. Do not expose the API before these gates pass.
5. Deploy only after approved configuration and verify actual provider, storage, scanner, DB and release readiness. Real won-lead acceptance requires explicit authorization.
