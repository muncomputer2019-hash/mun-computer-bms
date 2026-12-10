# CRITICAL SECURITY FINDINGS & RULE 3 RISK VERIFICATION

**Target:** MUN COMPUTER ERP (`https://app.muncomputer.org/`, Firebase Project `appmuncomputerorg`)  
**Rule 3 Compliance Check:** Every risk explicitly enumerated under Master Prompt Rule 3 has been verified directly against source files, security rules, and automated tests—never assumed fixed without inspection.

---

## Summary of Critical & High Findings Remediated in Workspace

| ID | Severity | Finding | Resolution | Status |
| :--- | :--- | :--- | :--- | :--- |
| **CSF-01** | **CRITICAL** | Layer 4 TOTP authentication step bypassed in `verify-sms-otp` and `LoginPage.tsx` | Restored mandatory `ch3` TOTP challenge & UI `TOTP` step | **FIXED AND TESTED** |
| **CSF-02** | **CRITICAL** | Global 3-device quota bypassed (`+ 1` bug, auto-promotion of `PENDING_VERIFICATION`, accepted pending device tokens) | Restored strict `3`-device cap, `403 DEVICE_APPROVAL_REQUIRED`, rejected non-`TRUSTED` tokens everywhere | **FIXED AND TESTED** |
| **CSF-03** | **CRITICAL** | Hardcoded static AES fallback keys & plaintext Base32 TOTP secret acceptance in `server/crypto.ts` | Removed hardcoded fallback strings, deterministic per-user fallback key, and plaintext bypass | **FIXED AND TESTED** |
| **CSF-04** | **CRITICAL** | Deferred lazy collections (`reportArchiveBlobs`, `qa*`) silently dropped from Firestore commits on report exports & full restores | Expanded lazy-hydration middleware to `/export/*`, `/schedules/*/run`, `/csc/reports/generate`, `/restore/execute`, `/purge-demo-data` | **FIXED AND TESTED** |
| **CSF-05** | **HIGH** | TOTP secret injection possible via caller-supplied `secret` in `/api/auth/totp/confirm-setup` | Enforced server-provisioned `actor.totpSecretEncrypted` validation (`403` on mismatch) | **FIXED AND TESTED** |
| **CSF-06** | **HIGH** | Partial mobile substring collision in `findUserByIdentifier` | Enforced strict normalized 10-digit suffix equality | **FIXED AND TESTED** |
| **CSF-07** | **HIGH** | Cross-staff appointment modification/reassignment & view-only portal cancellation escalation | Enforced `canModifyAppointmentRecord` + `appointments.ASSIGN` + removed `VIEW` bypass on `/my/:id/*` | **FIXED AND TESTED** |
| **CSF-08** | **HIGH** | Cross-scope IDOR on `PATCH /api/erp/follow-ups/:id` | Enforced `canAccessApplication(actor, parentApp)` (`403`) | **FIXED AND TESTED** |

---

## Rule 3 Specific Investigations (10 Mandatory Checks)

1. **Are password hashes accessible through team-readable user documents?**
   - **Result:** **VERIFIED SAFE (LOCAL & Rules Static)** · **NOT VERIFIED (Live Production Data)**
   - **Evidence:** `firestore.rules:308-309` restricts `/users/{userId}` `get` to `isOwner(userId) || isMasterAdmin()` and `list` to `isMasterAdmin()`; `hasNoSecretFields(data)` explicitly blocks `passwordHash`, `password`, `plaintextPassword`, `passwordAlgo`, and `otpHash`. Private auth docs reside under `/users/{uid}/private/{docId}` and `/auth_users/{docId}` (`allow read, write: if false;`). Backend API serializers in `server/securityStore.ts` strip `passwordHash`, `passwordHistory`, `totpSecretEncrypted`, and `recoveryCodeHashes`.

2. **Are TOTP secrets directly readable or modifiable by clients?**
   - **Result:** **FIXED AND TESTED (LOCAL)** · **NOT VERIFIED (Emulator/Prod)**
   - **Evidence:** In `firestore.rules`, `/auth_users/{docId}` and `/users/{uid}/private/{docId}` have `allow read, write: if false;`, and `hasNoSecretFields` blocks `totpSecret`, `totpSecretEncrypted`, `recoveryCodeHashes`, and `lastTotpStepUsed` on `/users/{uid}`. On the backend, **CSF-05** closed client secret injection on `/api/auth/totp/confirm-setup` (`server/authRoutes.ts`), and **CSF-03** removed plaintext Base32 acceptance and static fallback keys (`server/crypto.ts`). Verified by `tests/audit_regression_fixes.test.ts` and `tests/totp_persistence_multi_instance.test.ts`.

3. **Can verified email users access customer records without appropriate authorization?**
   - **Result:** **VERIFIED SAFE (LOCAL & Rules Static)** · **NOT VERIFIED (Emulator/Prod)**
   - **Evidence:** Zero `isEmailVerified()` bypasses exist on operational collections in `firestore.rules`. `/customers/{customerId}` (`firestore.rules:553`) and `/erp_customers/{docId}` (`firestore.rules:474`) are `allow read, write: if false;`. All customer access routes through backend `/api/erp/customers*` and `/api/csc/customers*` gated by 4-layer session auth (`requireAuth`) and module/role RBAC.

4. **Can users modify their own session role, expiry, or revocation fields?**
   - **Result:** **VERIFIED SAFE (LOCAL & Rules Static)**
   - **Evidence:** Both `/sessions/{sessionId}` (`firestore.rules:464`) and `/auth_sessions/{docId}` (`firestore.rules:466`) are locked (`allow read, write: if false;`). On `/users/{userId}`, self-updates (`firestore.rules:367-370`) allow only `['fullName', 'profilePhotoUrl', 'address', 'emergencyContact', 'lastLoginAt', 'updatedAt']` while locking `role`, `status`, `isMasterAdmin`, `uid`, `userId`, and banning `permissions`/`customPermissions`/`customRoleCode` (`firestore.rules:203-205`). Backend sliding refresh enforces a hard 240-minute ceiling.

5. **Can Staff modify appointments belonging to other users?**
   - **Result:** **FIXED AND TESTED (LOCAL)**
   - **Evidence:** Previously, Staff could modify other staff appointments or misuse `appointments.VIEW` on `/api/appointments/my/:id/*`. Added `canModifyAppointmentRecord(actor, record)` in `server/appointmentRoutes.ts`, enforced `appointments.ASSIGN` / `ADMIN` / `MANAGER` checks on `/assign`, and removed `VIEW` permission bypass from `isPortalAppointmentOwner()`. Verified by `tests/appointments.test.ts` and `tests/audit_regression_fixes.test.ts`.

6. **Do bootstrap Admin email/UID lists grant unintended privileges?**
   - **Result:** **VERIFIED SAFE (LOCAL & Rules Static)** · **NOT VERIFIED (Prod Console)**
   - **Evidence:** Legacy bootstrap lists are absent. `firestore.rules` pins Master Admin exclusively to `UID = Tdzhlv7hycUNYItrcI9G0nAWf112`, `email = sarminakhatun482@gmail.com` (`email_verified == true`), and `userId = MC2627110001`. Core Manager (`UID = fVhllWK74PaSS8Hr6ZzSltsx0Az2`, `email = mamunreja482@gmail.com`, `MC2627110002`) is explicitly excluded via `isPinnedManagerIdentity()` and `isPinnedManagerTarget()`. Verified by `tests/phase2_auth_and_sync.test.ts` (Task 1) and `tests/sl007_audit_remediation.test.ts` (SL007-04).

7. **Do CAPTCHA security logs fail because of Firestore SDK/API incompatibility?**
   - **Result:** **VERIFIED SAFE (LOCAL)**
   - **Evidence:** `syncSecurityLogToFirebase()` (`server/firebaseAdminDb.ts:1837-1851`) safely guards `firestore.collection('auth_audit_logs')` and `docRef.set` existence before invoking `await docRef.set(log)` and catches failures through `logSafeFirestoreSyncError` without crashing CAPTCHA verification. Verified by `tests/sl007_audit_remediation.test.ts` (SL007-02).

8. **Does security log persistence actually work?**
   - **Result:** **VERIFIED SAFE (LOCAL/Mock)** · **NOT VERIFIED (`appmuncomputerorg` Prod)**
   - **Evidence:** Security audit events write to `securityStore.securityLogs`, `phase08Store.tamperAuditLogs` (hash-chained), and `auth_audit_logs` via `syncSecurityLogToFirebase`. Live persistence into production Firestore `appmuncomputerorg` requires production Admin SDK credentials unavailable in this sandbox (`NOT VERIFIED`).

9. **Is global device approval enforced on the backend?**
   - **Result:** **FIXED AND TESTED (LOCAL)**
   - **Evidence:** **CSF-02** restored `MAX_GLOBAL_APPROVED_DEVICES = 3` across `ADMIN + MANAGER + STAFF` (`server/phase08/phase08Store.ts:registerOrTouchDevice`), transactional lock enforcement via `runGlobalDeviceQuotaTransaction()` (`server/firebaseAdminDb.ts:1876`), `403 DEVICE_APPROVAL_REQUIRED` in `/api/auth/verify-totp`, and `verificationStatus !== 'TRUSTED'` rejection in `evaluateSessionToken`, `requireAuth`, `verifyActiveSessionInFirebase`, `/session-status`, and `/refresh`. Verified by `tests/sl01_20_hardening.test.ts`, `tests/phase08.test.ts`, and `tests/totp_persistence_multi_instance.test.ts`.

10. **Can old or revoked sessions remain active?**
    - **Result:** **VERIFIED SAFE (LOCAL)**
    - **Evidence:** Revoked sessions (`revokedTokenHashes`, `sess.isRevoked`), `REVOKED`/`SUSPICIOUS`/`PENDING_VERIFICATION` devices, expired Remember-Me sessions, and sessions issued prior to `passwordChangedAt` are rejected immediately on every authenticated route (`evaluateSessionToken`, `requireAuth`, `verifyActiveSessionInFirebase`, `/session-status`, `/refresh`). Outage of Firestore session verification fails closed with `503`. Verified by `tests/sl007_da_p0_02_session_fail_closed.test.ts` and `tests/sl01_20_hardening.test.ts`.
