# AUTO-FIX CHANGELOG — MUN COMPUTER ERP

**Backup Location (Pre-Edit Verbatim Snapshots):** `/.backups/20261210T054550Z/`  
All 18 modified pre-existing workspace files were backed up verbatim before modification. Zero customer, financial, TOTP, or production Firebase data was modified or deleted.

---

## Modified Source Files (`10` Files)

| File | Summary of Reversible Fix | Verification |
| :--- | :--- | :--- |
| `server/crypto.ts` | Removed hardcoded fallback production keys (`mun-computer-phase02-dev-secret-key`, `mun-computer-production-fallback-secret-2026`, `mun-computer-master-data-fallback-key`, `mun-computer-master-totp-fallback-key`) from `getCandidateDataAesKeys()` and `getCandidateTotpAesKeys()`. Removed `deriveUserTotpFallbackKey` fallback and plaintext Base32 bypass in `decryptTotpSecret()`. Wrapped `decodeURIComponent()` in `parseCookies()` inside `try/catch`. | `tests/audit_regression_fixes.test.ts`, `tests/totp_persistence_multi_instance.test.ts`, `tests/sl01_20_hardening.test.ts` PASS |
| `server/securityStore.ts` | Replaced substring `.includes(cleanDigits)` check in `findUserByIdentifier()` with strict normalized 10-digit suffix equality (`uDigits.slice(-10) === cleanDigits.slice(-10)`). | `tests/audit_regression_fixes.test.ts` PASS |
| `server/phase08/phase08Store.ts` | Fixed `registerOrTouchDevice()`: removed auto-promotion of `PENDING_VERIFICATION` to `TRUSTED`, fixed double-counting (`+ 1`) on existing-device touches, restored strict global 3-device quota (`MAX_GLOBAL_APPROVED_DEVICES = 3`) & `userDevicesCount === 0 && underGlobalQuota` rule with `PENDING_APPROVAL` audit recording. | `tests/phase08.test.ts`, `tests/sl01_20_hardening.test.ts` PASS |
| `server/app.ts` | 1) Enforced `verificationStatus !== 'TRUSTED'` rejection in `evaluateSessionToken()` and `requireAuth()`.<br>2) Expanded `createLazyHydrationMiddleware('report_blobs')` to `/api/*/reports/export/pdf`, `/export/excel`, `/schedules/:scheduleCode/run`, `/api/csc/reports/generate`, and mounted `report_blobs` + `qa_registry` (with `backup_bundles`) on `/restore/execute` and `/purge-demo-data` so deferred collections are never silently dropped from Firestore commits. | `tests/phase12_part3_blockers.test.ts`, `tests/phase2_auth_and_sync.test.ts`, `npm test` (151/151) PASS |
| `server/firebaseAdminDb.ts` | Enforced `verificationStatus !== 'TRUSTED'` rejection (covering `PENDING_VERIFICATION` as well as `REVOKED`/`SUSPICIOUS`) in `verifyActiveSessionInFirebase()`. | `tests/sl007_da_p0_02_session_fail_closed.test.ts`, `tests/phase2_auth_and_sync.test.ts` PASS |
| `server/authRoutes.ts` | 1) Restored mandatory Layer 4 TOTP (`ch3` challenge, first-time setup QR/manual secret, `OTP_VERIFIED` audit log, no premature session minting) in `POST /api/auth/verify-sms-otp`.<br>2) Restored `403 DEVICE_APPROVAL_REQUIRED` block + security log capture in `POST /api/auth/verify-totp`.<br>3) Closed TOTP secret injection in `handleConfirmTotpSetup` (`403` if caller `secret` does not match server-provisioned `actor.totpSecretEncrypted`).<br>4) Added `try/catch` (`500`) around `decryptTotpSecret` in `/api/auth/recovery-codes/regenerate`.<br>5) Blocked non-`TRUSTED` devices on `/api/auth/session-status` and `/api/auth/refresh`. | `tests/security.test.ts`, `tests/audit_regression_fixes.test.ts`, `tests/totp_persistence_multi_instance.test.ts` PASS |
| `server/appointmentRoutes.ts` | Added `canModifyAppointmentRecord(actor, record)` across edit/reschedule/status/assign routes; required `ADMIN`/`MANAGER`/`appointments.ASSIGN` when assigning to another staff member; removed `hasPermission(actor, 'appointments', 'VIEW')` bypass from `isPortalAppointmentOwner()`. | `tests/appointments.test.ts`, `tests/audit_regression_fixes.test.ts` PASS |
| `server/cscRoutes.ts` | Replaced `id: Date.now()` with `erpStore.nextNumericId('customer')` to prevent concurrent numeric ID collisions. | `tests/csc.test.ts` PASS |
| `server/erpRoutes.ts` | Added `canAccessApplication(actor, parentApp)` (`403`) check in `PATCH /api/erp/follow-ups/:id`. | `tests/erp.test.ts`, `tests/audit_regression_fixes.test.ts` PASS |
| `frontend/pages/LoginPage.tsx` | Restored Layer 4 `setStep('TOTP')` transition in `handleMainLoginSubmit`, restored `DEVICE_PENDING` handling in `handleTotpSubmit`, removed undefined `setTotpRequiresSetup` call while keeping all `LOGIN-DESIGN-LOCK.md` elements intact. | `tests/login_ui_lock.test.ts`, `npx tsc --noEmit`, `vite build` PASS |

---

## Dependency & Lockfile Changes
- Regenerated deterministic `/package-lock.json` via `npm install --package-lock-only` and deleted stray `/bun.lock`. Verified by `tests/sl01_05_wave1_remediation.test.ts` PASS.

---

## Test Suite Updates & Additions (`8` Files Updated, `1` Created)
- **Updated (`tests/`):** `testAuthHelper.ts`, `security.test.ts`, `totp_persistence_multi_instance.test.ts`, `sl01_20_hardening.test.ts`, `phase08.test.ts`, `phase2_auth_and_sync.test.ts`, `phase2_phase3_sl15_30_remediation.test.ts`, `step5_rate_limit_and_ip.test.ts`, `master_audit_security_and_journal.test.ts` — aligned auth helpers and integration tests from the legacy 3-layer bypass to the enforced 4-layer TOTP + global 3-device approval policy.
- **Created:** `/tests/audit_regression_fixes.test.ts` — targeted security regression coverage (`parseCookies` URIError resilience, plaintext Base32 rejection, strict 10-digit suffix mobile lookup, TOTP secret injection block, view-only portal cancellation block, cross-staff appointment modify/assign block, and `/api/erp/follow-ups/:id` IDOR block).
- **Pre-Edit Backups Restorable From:** `/.backups/20261210T054550Z/`.
