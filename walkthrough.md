# Walkthrough — Security Audit & Remediation Verification

# Security Summary

During the 15-level source-code, authentication, RBAC, database, and rules audit of **MUN COMPUTER ERP**, 11 confirmed code-level defects and regressions were identified, backed up to `/.backups/20261210T054550Z/`, fixed permanently in the workspace, and verified locally:

1. **Layer 4 TOTP & Global 3-Device Quota Restored (`server/authRoutes.ts`, `server/phase08/phase08Store.ts`, `server/app.ts`, `server/firebaseAdminDb.ts`, `frontend/pages/LoginPage.tsx`):** Restored mandatory `ch3` TOTP issuance after SMS OTP, fixed off-by-one `+ 1` & `PENDING_VERIFICATION` auto-promotion in `registerOrTouchDevice()`, restored `403 DEVICE_APPROVAL_REQUIRED` on 2nd/4th+ devices, and blocked any non-`TRUSTED` device token across session verification, `/session-status`, and `/refresh`.
2. **Cryptographic & TOTP Injection Hardening (`server/crypto.ts`, `server/authRoutes.ts`):** Removed hardcoded production fallback AES keys (`mun-computer-*`), removed deterministic per-user fallback key derivation and plaintext Base32 acceptance in `decryptTotpSecret()`, wrapped `parseCookies()` `decodeURIComponent()` against `URIError`, wrapped recovery-code regeneration decryption in `try/catch`, and blocked TOTP secret injection on `/api/auth/totp/confirm-setup` (`403` on mismatch against server-provisioned `actor.totpSecretEncrypted`).
3. **RBAC, Lookup & IDOR Tightening (`server/securityStore.ts`, `server/appointmentRoutes.ts`, `server/erpRoutes.ts`, `server/cscRoutes.ts`):** Enforced strict normalized 10-digit suffix mobile lookup in `findUserByIdentifier()`, enforced `canModifyAppointmentRecord()` + `appointments.ASSIGN` + removed `VIEW` bypass from `isPortalAppointmentOwner()`, added `canAccessApplication()` check on `PATCH /api/erp/follow-ups/:id`, and switched CSC quick-create customer IDs to `erpStore.nextNumericId('customer')`.
4. **Deferred Lazy-Hydration Data-Loss Fix (`server/app.ts`):** Expanded `createLazyHydrationMiddleware` (`report_blobs`, `qa_registry`) onto `/api/*/reports/export/*`, `/api/*/reports/schedules/:scheduleCode/run`, `/api/csc/reports/generate`, `/api/*/security/restore/execute`, and `/api/v1/security/purge-demo-data` so archived report blobs and QA collections are never skipped during Firestore commits or full restores.

All verification gates (**LOCAL** sandbox only — **EMULATOR** and **PRODUCTION** remain `NOT VERIFIED` pending owner approval):
- `npx tsc --noEmit` (`npm run lint`): **PASS** (`0` errors)
- `npx eslint firestore.rules`: **PASS** (`0` errors)
- `npm test` (`24` files): **PASS** (`151/151` passed, `0` failed)
- Extra non-emulator test suites (`26` files): **PASS** (`112/112` passed across `68/68` + `44/44`)
- `npm run build` (`vite build` + serverless bundles + `smoke:serverless`): **PASS**

---

## PoC Verification

- **Malformed Cookie & Plaintext Base32 Rejection + Secret Injection + Appointment/Follow-up IDOR (`tests/audit_regression_fixes.test.ts`):**
  - `parseCookies('mun_session=valid_tok; bad_cookie=%E0%A4%A; mun_csrf=csrf_123')` returns raw `%E0%A4%A` without throwing `URIError`.
  - `decryptTotpSecret('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', 'MC2627110001')` throws rather than accepting unencrypted Base32.
  - `findUserByIdentifier()` matches full 10-digit suffix strictly and rejects 9-digit substrings (`undefined`).
  - `POST /api/auth/totp/confirm-setup` with forged `secret` returns `403`.
  - Cross-staff appointment modification/reassignment, view-only `/api/appointments/my/:id/cancel`, and out-of-scope `PATCH /api/erp/follow-ups/:id` all return `403`.
- **Sequential 4-Layer Auth & 3-Device Quota (`tests/sl01_20_hardening.test.ts`, `tests/phase08.test.ts`, `tests/totp_persistence_multi_instance.test.ts`):**
  - `POST /api/auth/verify-sms-otp` returns `nextStep: 'TOTP'` (`ch3.*`) without minting a session.
  - 4th device globally returns `403 DEVICE_APPROVAL_REQUIRED` and cannot access `/api/auth/session-status`, `/api/auth/refresh`, or protected routes until Master Admin approval/slot replacement.
- **18-Module Backup, Report Blob Persistence & FULL Restore Reconciliation (`tests/phase12_part3_blockers.test.ts`):**
  - Exported archived PDF (`saveToArchive: true`), full-app mutations, `FULL` restore execution, and cold `MockFirestore` re-hydration passed exact SHA-256 reconciliation across all modules (`5/5` subtests PASS).
- **Live HTTP Endpoint Smoke Probes (`http://127.0.0.1:3000`):**
  - `GET /` -> `200`, `GET /api/health` -> `200`, `GET /api/auth/config` -> `200`, `GET /api/auth/captcha` -> `200`, `GET /api/erp/customers` (unauthenticated) -> `401`, `POST /api/auth/login` (legacy disabled) -> `410`, `GET /api/auth/session-status` -> `200` (`authenticated: false`).
