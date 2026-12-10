# FIRESTORE & STORAGE SECURITY RULES AUDIT

**Firebase Project:** `appmuncomputerorg` | **Firestore DB:** `(default)` | **Storage Bucket:** `appmuncomputerorg.firebasestorage.app`  
**Audit Scope:** Static & ESLint audit of `/firestore.rules`, `/DRAFT_firestore.rules`, `/storage.rules`, `/DRAFT_storage.rules`, `/DRAFT_storage_activation.rules`, `/firebase.json`, and `/.firebaserc`.  
**Zero Unauthorized Rules Changes:** Per `AGENTS.md` §3, no rules files were modified or deployed during this audit.

---

## Verification Boundary

| Environment | Check Method | Outcome | Notes |
| :--- | :--- | :--- | :--- |
| **LOCAL (Static & ESLint)** | `npx eslint firestore.rules` (`@firebase/eslint-plugin-security-rules`) + byte-diff vs `DRAFT_*` + static rule inspection | **VERIFIED SAFE** (`0` warnings/errors) | `firestore.rules` === `DRAFT_firestore.rules` (`diff` exit `0`); `storage.rules` === `DRAFT_storage.rules` |
| **EMULATOR (Local Rules Unit Testing)** | `tests/firestore.rules.emulator.test.ts`, `tests/storage.rules.emulator.test.ts`, `tests/real_firestore_emulator_integration.test.ts` | **NOT VERIFIED** | Java runtime (`java`) is absent in this container; see `BLOCKED-ITEMS-OWNER-APPROVAL.md` for Windows PowerShell command |
| **LEGACY ARCHIVED TEST** | `tests/firestore.rules.test.ts` | **FAILED (`ENOENT`)** | References removed `docs/MUN_FINAL_ROLE_BASED_FIRESTORE_RULES.rules` & requires running emulator; superseded by `tests/firestore.rules.emulator.test.ts` |
| **PRODUCTION (`appmuncomputerorg`)** | Live deployed rules inspection / deployment | **NOT VERIFIED / BLOCKED — OWNER APPROVAL REQUIRED** | Requires owner Firebase CLI session (`firebase deploy --only firestore:rules`) |

---

## Firestore Rules (`firestore.rules` — 596 Lines) Analysis

1. **Global Default-Deny Safety Net (`firestore.rules:33-35`):**
   - `match /{document=**} { allow read, write: if false; }` ensures every unmentioned collection or subcollection is denied cleanly.
2. **Identity Pinning & Privilege Separation (`firestore.rules:86-159`):**
   - `isMasterAdmin()` requires `isEmailVerified()`, exact UID `Tdzhlv7hycUNYItrcI9G0nAWf112`, exact email `sarminakhatun482@gmail.com`, `!isPinnedManagerIdentity()`, and `ADMIN` / `ACTIVE` / `MC2627110001` checks when `/users/{uid}` exists.
   - `isPinnedManagerIdentity()` & `isPinnedManagerTarget()` permanently exclude UID `fVhllWK74PaSS8Hr6ZzSltsx0Az2`, email `mamunreja482@gmail.com`, and `MC2627110002` from `/admins`, `isMasterAdmin()`, and `ADMIN` promotion.
   - Zero legacy Gmail addresses or anonymous auth (`sign_in_provider != 'anonymous'`) permitted.
3. **Protection of Credentials, TOTP, Sessions & PII (`firestore.rules:135-145, 307-384, 464-476`):**
   - `hasNoSecretFields(data)` explicitly rejects `passwordHash`, `password`, `plaintextPassword`, `passwordAlgo`, `totpSecret`, `totpSecretEncrypted`, `recoveryCodeHashes`, `lastTotpStepUsed`, `otpHash`, `apiKey`, `privateKey`, `secret`, `credentialsSecret`, `serviceAccountJson`, `accessToken`.
   - `/users/{userId}`: `allow get` strictly for `isOwner(userId) || isMasterAdmin()`; `allow list` strictly `isMasterAdmin()`; self-update strictly bounded via `affectedKeys().hasOnly(['fullName', 'profilePhotoUrl', 'address', 'emergencyContact', 'lastLoginAt', 'updatedAt'])`; `permissions`, `customPermissions`, and `customRoleCode` explicitly rejected (`lines 203-205`).
   - `/users/{userId}/private/{docId}` and `/users/{userId}/otpChallenges/{challengeId}`: `allow read, write: if false;`.
   - `/sessions/{sessionId}`, `/auth_users/{docId}`, `/auth_sessions/{docId}`, `/auth_challenges/{docId}`, `/auth_rate_limits/{docId}`, `/auth_audit_logs/{docId}`: `allow read, write: if false;`.
4. **Customer, ERP, Finance, Audit & Backup Collections (`firestore.rules:478-594`):**
   - All operational collections (`/customers`, `/erp_customers`, `/erp_customer_tombstones`, `/applications`, `/payments`, `/refunds`, `/expenses`, `/income`, `/finance*`, `/employees`, `/payrollRuns`, `/appointments`, `/cscOrders`, `/pvcOrders`, `/annapurnaCases`, `/auditLogs`, `/securityLogs`, `/registeredDevices`, `/systemBackups`, `/phase08_backup_bundles*`, `/reportArchiveBlobs*`) are locked (`allow read, write: if false;`) and accessed exclusively through authenticated `/api/*` endpoints using the Admin SDK.
   - `/settings/{settingDocId}` blocks client reads/writes of `integrationsConfig` (`lines 391, 396`) and limits active users strictly to `pref_${request.auth.uid}` UI language/theme fields (`lines 393, 408-422`).
   - `/notifications/{notificationId}` permits recipient `get`/`list` only where `existing().recipientUid == request.auth.uid`, denies client `create`/`delete`, and restricts `update` strictly to marking `isRead = true` (`lines 433-454`).

---

## Firebase Storage Rules (`storage.rules` & Candidates)

1. **Active Policy (`storage.rules` === `DRAFT_storage.rules`):**
   - `match /{allPaths=**} { allow read, write: if false; }` (`ENABLE_FIREBASE_STORAGE = false` in `frontend/services/firebase.ts`).
   - Verified by `tests/phase12_part3_blockers.test.ts` (Subtest 4), `tests/phase08.test.ts`, and `tests/sl007_audit_remediation.test.ts` (SL007-04).
2. **Staging Candidate (`DRAFT_storage_activation.rules`):**
   - Remains preparation-only until owner enables Cloud Storage billing, provisions `portalUid` bindings, and passes all 20 tests in `tests/storage.rules.emulator.test.ts` against a real Java Emulator Suite.
