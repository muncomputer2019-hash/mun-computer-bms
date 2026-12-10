# ALL PROBLEMS AND ROOT CAUSES — MUN COMPUTER ERP

Every confirmed defect discovered during this audit is documented below with its root cause, exact affected files/functions, fix implemented, and verification status.

---

## Defect Register

### P-01 — Layer 4 Google Authenticator TOTP Bypassed During Login (`CRITICAL`)
- **Severity:** CRITICAL  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/authRoutes.ts`: `POST /api/auth/verify-sms-otp`
  - `frontend/pages/LoginPage.tsx`: `handleMainLoginSubmit`
- **Root Cause:** `POST /api/auth/verify-sms-otp` immediately evaluated device approval and issued an active session + `accessToken`, skipping the mandatory `ch3.` TOTP challenge (`nextStep: 'TOTP'`). In parallel, `LoginPage.tsx` short-circuited on `res.data.user` before transitioning `step` to `'TOTP'`.
- **Fix Implemented:** Restored mandatory `ch3` TOTP challenge issuance in `POST /api/auth/verify-sms-otp` (provisioning encrypted secret + QR/manual setup on first enrollment and logging `OTP_VERIFIED`), and updated `LoginPage.tsx` (`handleMainLoginSubmit`) to advance to `'TOTP'` while removing the stray undefined `setTotpRequiresSetup` call caught by `tsc --noEmit`.
- **Verification:** `tests/security.test.ts`, `tests/sl01_20_hardening.test.ts`, `tests/totp_persistence_multi_instance.test.ts`, `tests/step5_rate_limit_and_ip.test.ts`, `tests/master_audit_security_and_journal.test.ts`, `npx tsc --noEmit` — all PASS.

### P-02 — Global 3-Device Quota Bypass & Auto-Promotion of Unapproved Devices (`CRITICAL`)
- **Severity:** CRITICAL  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/phase08/phase08Store.ts`: `registerOrTouchDevice()`
  - `server/authRoutes.ts`: `POST /api/auth/verify-totp`, `GET/POST /api/auth/session-status`, `POST /api/auth/refresh`
  - `server/app.ts`: `evaluateSessionToken()`, `requireAuth()`
  - `server/firebaseAdminDb.ts`: `verifyActiveSessionInFirebase()`
- **Root Cause:**
  1. `registerOrTouchDevice()` contained an off-by-one `+ 1` on existing-device touches, could auto-promote previously `PENDING_VERIFICATION` devices to `TRUSTED`, and failed to strictly enforce the global `3`-device quota across `ADMIN + MANAGER + STAFF`.
  2. `evaluateSessionToken()`, `requireAuth()`, `verifyActiveSessionInFirebase()`, `/api/auth/session-status`, and `/api/auth/refresh` rejected `REVOKED`/`SUSPICIOUS` devices but allowed `PENDING_VERIFICATION` devices to remain active if a token existed.
  3. `POST /api/auth/verify-totp` lacked the `403 DEVICE_APPROVAL_REQUIRED` block when `verificationStatus !== 'TRUSTED'`.
- **Fix Implemented:** Restored `MAX_GLOBAL_APPROVED_DEVICES = 3` (`userDevicesCount === 0 && underGlobalQuota`) without auto-promotion, restored `403 DEVICE_APPROVAL_REQUIRED` + `secLogs` recording in `/api/auth/verify-totp`, updated `LoginPage.tsx` (`handleTotpSubmit`) to transition cleanly to `DEVICE_PENDING`, and enforced `verificationStatus !== 'TRUSTED'` rejection across `app.ts`, `firebaseAdminDb.ts`, `/session-status`, and `/refresh`.
- **Verification:** `tests/sl01_20_hardening.test.ts` (SL-16/17/18), `tests/phase08.test.ts`, `tests/totp_persistence_multi_instance.test.ts`, `tests/phase2_auth_and_sync.test.ts` — all PASS.

### P-03 — Hardcoded Fallback Cryptographic Keys & Plaintext Base32 TOTP Bypass (`CRITICAL`)
- **Severity:** CRITICAL  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/crypto.ts`: `getCandidateDataAesKeys()`, `getCandidateTotpAesKeys()`, `decryptTotpSecret()`
- **Root Cause:**
  1. `getCandidateDataAesKeys()` and `getCandidateTotpAesKeys()` appended static hardcoded strings (`mun-computer-phase02-dev-secret-key`, `mun-computer-production-fallback-secret-2026`, `mun-computer-master-data-fallback-key`, `mun-computer-master-totp-fallback-key`) when production keys were unset or as candidate keys.
  2. `decryptTotpSecret()` used deterministic `deriveUserTotpFallbackKey` / `deriveUserTotpFallbackSecret` fallbacks and accepted unencrypted plaintext Base32 secrets directly.
- **Fix Implemented:** Removed hardcoded fallback secrets from both key-candidate functions, removed deterministic per-user fallback key derivation, and removed plaintext Base32 acceptance from `decryptTotpSecret()`. (`captchaCrypto.ts:getServerSecret()` already safely restricts fallback to `!isExplicitProductionEnv()`.)
- **Verification:** `tests/audit_regression_fixes.test.ts` (Subtest 1) & `tests/totp_persistence_multi_instance.test.ts` (Subtests 4–5) — PASS.

### P-04 — TOTP Secret Injection on `/api/auth/totp/confirm-setup` (`HIGH`)
- **Severity:** HIGH  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/authRoutes.ts`: `handleConfirmTotpSetup` (`POST /api/auth/totp/confirm-setup`, `POST /api/auth/totp/enable`)
- **Root Cause:** If a client submitted an arbitrary `secret` in `req.body`, the confirmation handler could accept caller-controlled Base32 material instead of strictly binding confirmation to the server-provisioned `actor.totpSecretEncrypted` generated by `POST /api/auth/totp/setup`.
- **Fix Implemented:** Required `actor.totpSecretEncrypted` to already be provisioned by `/api/auth/totp/setup` (`decryptTotpSecret`) and rejected any mismatched caller-supplied `req.body.secret` with `403`.
- **Verification:** `tests/audit_regression_fixes.test.ts` (Subtest 3) — PASS.

### P-05 — Missing `try/catch` Around `decryptTotpSecret()` in Recovery Code Regeneration (`MEDIUM`)
- **Severity:** MEDIUM  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/authRoutes.ts`: `POST /api/auth/recovery-codes/regenerate`
- **Root Cause:** Unhandled decryption failure when key material mismatch occurred could throw an unhandled async error instead of returning a structured JSON `500` error.
- **Fix Implemented:** Wrapped `decryptTotpSecret` inside `try/catch`, returning `apiError(res, 'Unable to decrypt authenticator secret.', 500)`.
- **Verification:** `tests/security.test.ts`, `tests/totp_persistence_multi_instance.test.ts`, `npx tsc --noEmit` — PASS.

### P-06 — Substring Mobile Number Collision in User Lookup (`HIGH`)
- **Severity:** HIGH  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/securityStore.ts`: `findUserByIdentifier()`
- **Root Cause:** `findUserByIdentifier()` used `.includes(cleanDigits)` against stored phone digits, allowing partial digit substrings (e.g., 6–9 digit slices) to match unrelated accounts.
- **Fix Implemented:** Replaced substring `.includes()` with exact normalized 10-digit suffix equality (`cleanDigits.length === 10 && uDigits.length >= 10 && uDigits.slice(-10) === cleanDigits.slice(-10)`).
- **Verification:** `tests/audit_regression_fixes.test.ts` (Subtest 2) — PASS.

### P-07 — Cross-Staff Appointment Modification & Portal View-Only Escalation (`HIGH`)
- **Severity:** HIGH  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/appointmentRoutes.ts`: `canModifyAppointmentRecord()`, `PUT /:appointmentId`, `PATCH /:id/reschedule`, `PATCH /:id/status`, `PATCH /:id/assign`, `isPortalAppointmentOwner()`
- **Root Cause:**
  1. Staff could mutate or reassign appointments belonging to other staff members without `ADMIN`/`MANAGER` or `appointments.ASSIGN` authority.
  2. `isPortalAppointmentOwner()` accepted `hasPermission(actor, 'appointments', 'VIEW')`, letting view-only internal roles cancel or reschedule customers' portal appointments via `/api/appointments/my/:id/*`.
- **Fix Implemented:** Added `canModifyAppointmentRecord(actor, record)` enforced across edit, reschedule, status, and assign routes; required `ADMIN`/`MANAGER`/`appointments.ASSIGN` to assign to another user; removed `VIEW` permission bypass from `isPortalAppointmentOwner()`.
- **Verification:** `tests/appointments.test.ts`, `tests/audit_regression_fixes.test.ts` (Subtest 3) — PASS.

### P-08 — Follow-Up Update IDOR in ERP Workspace (`HIGH`)
- **Severity:** HIGH  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/erpRoutes.ts`: `PATCH /api/erp/follow-ups/:id`
- **Root Cause:** `PATCH /api/erp/follow-ups/:id` did not invoke `canAccessApplication(actor, parentApp)` when the follow-up belonged to an application outside a staff member's authorized scope.
- **Fix Implemented:** Looked up parent application (`erpStore.applications`) and denied unauthorized access with `403`.
- **Verification:** `tests/erp.test.ts`, `tests/audit_regression_fixes.test.ts` (Subtest 3) — PASS.

### P-09 — Malformed Cookie `URIError` DoS in `parseCookies()` (`MEDIUM`)
- **Severity:** MEDIUM  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/crypto.ts`: `parseCookies()`
- **Root Cause:** Unwrapped `decodeURIComponent(val)` threw `URIError` when any client sent a malformed `%` sequence in an HTTP `Cookie` header.
- **Fix Implemented:** Wrapped `decodeURIComponent` in `try/catch` returning raw `val` on malformed percent encoding.
- **Verification:** `tests/audit_regression_fixes.test.ts` (Subtest 1) — PASS.

### P-10 — Non-Sequential `Date.now()` Customer ID Collision Risk in CSC Customer Quick-Create (`LOW`)
- **Severity:** LOW  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/cscRoutes.ts`: CSC customer creation (`id: erpStore.nextNumericId('customer')`)
- **Root Cause:** Assigning `id: Date.now()` risked colliding numeric IDs under concurrent requests and diverged from `ErpStore`'s persisted sequence counter.
- **Fix Implemented:** Switched to `erpStore.nextNumericId('customer')`.
- **Verification:** `tests/csc.test.ts` — PASS.

### P-11 — Deferred Lazy-Hydration Silent Firestore Data-Loss on Report Exports & Full Restore (`CRITICAL`)
- **Severity:** CRITICAL *(Discovered dynamically via full non-emulator suite run (`phase12_part3_blockers.test.ts`))*  
- **Status:** **FIXED AND TESTED**  
- **Affected Files & Functions:**
  - `server/app.ts`: `createLazyHydrationMiddleware('report_blobs')` and `createLazyHydrationMiddleware('qa_registry')` route mounts
- **Root Cause:** Cold-start optimization defers `'reportArchiveBlobs'`, `'reportArchiveBlobChunks'`, `'qaTestCases'`, etc. via `deferredCollectionsSkipped`. `commitDomainToFirestore()` skips any collection still in `deferredCollectionsSkipped`. Because `createLazyHydrationMiddleware('report_blobs')` was omitted from `/api/*/reports/export/pdf`, `/export/excel`, `/schedules/:scheduleCode/run`, `/api/csc/reports/generate`, and `/api/*/security/restore/execute` (which also needed `'qa_registry'`), PDF archive blobs and restored QA/archive collections were silently dropped when persisted to Firestore!
- **Fix Implemented:** Mounted `createLazyHydrationMiddleware('report_blobs')` on all report export/schedule/CSC-generate routes and mounted `report_blobs` + `qa_registry` (alongside `backup_bundles`) on all `/restore/execute` and `/purge-demo-data` routes.
- **Verification:** `tests/phase12_part3_blockers.test.ts` (5/5 subtests PASS), `tests/phase2_auth_and_sync.test.ts` (8/8 PASS), `npm test` (151/151 PASS).

### P-12 — Build & Dependency Observations (Non-Code Blockers)
1. **Stray `bun.lock` & Missing `package-lock.json` (`FIXED AND TESTED`):** Removed stray `bun.lock` and generated deterministic `package-lock.json` (`tests/sl01_05_wave1_remediation.test.ts` PASS).
2. **`npm audit` Transitive Advisory (`BLOCKED — OWNER APPROVAL REQUIRED`):** `exceljs@4.4.0` pulls `unzipper` (2 high advisories for Zip Slip). `exceljs` is already on latest `4.4.0` and used exclusively for `.xlsx` writing, not zip extraction.
3. **Vite Main Bundle Size (`3,930.95 kB` / `888.08 kB` gzip):** Pre-existing bundle size warning due to static imports (`usersFirestore.ts`, `runtimeSync.ts`, PDF/Excel libs) across lazy pages; safe functionally, documented for future code-splitting.
4. **Archived Legacy Test File (`tests/firestore.rules.test.ts`):** Expects deleted `docs/MUN_FINAL_ROLE_BASED_FIRESTORE_RULES.rules` and running Emulator; superseded by active `tests/firestore.rules.emulator.test.ts`.
