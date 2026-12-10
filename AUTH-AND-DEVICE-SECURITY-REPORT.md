# AUTHENTICATION, TOTP & DEVICE SECURITY REPORT

**Enforced Flow:** `User ID / Mobile + Password` → `Dynamic SVG CAPTCHA` → `Fast2SMS SMS OTP` → `Google Authenticator TOTP (or Single-Use Recovery Code)` → `Global Device Approval (Max 3 Approved Devices)` → `Dashboard`  
**Canonical Login UI Lock:** Preserved per `docs/LOGIN-DESIGN-LOCK.md` & `AGENTS.md` §2.4 (`tests/login_ui_lock.test.ts` PASS).

---

## Security Controls Restored & Verified (`LOCAL`)

1. **Sequential 4-Layer Challenge Pipeline (`server/authRoutes.ts` & `frontend/pages/LoginPage.tsx`):**
   - **Legacy Single-Step `/api/auth/login`:** Disabled (`410 Gone`, verified on both unit tests and `http://127.0.0.1:3000`).
   - **Layer 1 (`/api/auth/login-credentials`):** Constant-time response timing on unknown users; bcrypt-12 password verification; strict normalized 10-digit suffix mobile match (`findUserByIdentifier()` fixed in `server/securityStore.ts`); issues single-use `ch1.` challenge.
   - **Layer 2 (`/api/auth/captcha` + `/api/auth/verify-captcha`):** Single-use HMAC-signed SVG CAPTCHA (`cap1.`) backed by cross-instance consumed-nonce tracking; dispatches Fast2SMS DLT OTP (`FAST2SMS_API_KEY`) and issues `ch2.` challenge (`sandboxOtpPreview` suppressed unless explicitly in test/sandbox non-prod mode).
   - **Layer 3 (`POST /api/auth/verify-sms-otp`):** Fixed regression where Layer 4 TOTP was skipped — now enforces OTP validation, logs `OTP_VERIFIED`, provisions encrypted first-time TOTP enrollment secret if needed (`manualSecret` + QR URI), and issues single-use `ch3.` TOTP challenge without minting a session early.
   - **Layer 4 (`POST /api/auth/verify-totp` + `LoginPage.tsx`):** Validates 6-digit Google Authenticator TOTP (`window: 1`) with monotonic anti-replay (`lastTotpStepUsed`) OR hashed single-use recovery code, then checks global device approval BEFORE completing session establishment.

2. **TOTP Cryptographic Hardening (`server/crypto.ts`, `server/authRoutes.ts`):**
   - Removed all hardcoded AES fallback keys (`mun-computer-*`) from `getCandidateDataAesKeys()` and `getCandidateTotpAesKeys()`.
   - Removed deterministic per-user fallback key derivation (`deriveUserTotpFallbackKey`) and plaintext Base32 acceptance from `decryptTotpSecret()`. (`v2-aes-256-gcm` authenticated encryption enforced; dual-key rotation via `*_PREVIOUS_KEYS` preserved cleanly.)
   - Closed TOTP secret injection on `POST /api/auth/totp/confirm-setup` (`handleConfirmTotpSetup`) by requiring prior server provisioning on `actor.totpSecretEncrypted` and rejecting mismatched caller-supplied `secret` with `403`.
   - Guarded `decryptTotpSecret()` in `POST /api/auth/recovery-codes/regenerate` with `try/catch` (`500`).

3. **Global 3-Device Approval Gate (`server/phase08/phase08Store.ts`, `server/app.ts`, `server/authRoutes.ts`, `server/firebaseAdminDb.ts`):**
   - Enforced `MAX_GLOBAL_APPROVED_DEVICES = 3` globally across `ADMIN + MANAGER + STAFF` accounts via `runGlobalDeviceQuotaTransaction()`.
   - Fixed `registerOrTouchDevice()` to eliminate `+ 1` quota miscount and eliminate silent `PENDING_VERIFICATION -> TRUSTED` auto-promotion. Only a user's first device (`userDevicesCount === 0`) when global approved count `< 3` receives automatic `TRUSTED` status; subsequent devices or 4th+ global devices receive `PENDING_VERIFICATION` and trigger `403 DEVICE_APPROVAL_REQUIRED` in `/api/auth/verify-totp`.
   - Enforced `verificationStatus !== 'TRUSTED'` rejection across `evaluateSessionToken()`, `requireAuth()`, `verifyActiveSessionInFirebase()`, `GET/POST /api/auth/session-status`, and `POST /api/auth/refresh` (blocking `PENDING_VERIFICATION`, `REVOKED`, and `SUSPICIOUS`).
   - Only Master Admin can approve, replace a slot (`replaceDeviceId`), revoke, or flag devices (`tests/sl01_20_hardening.test.ts` SL-04/16/17/18 PASS).
   - Signed `mun_device_id` `HttpOnly` cookies prevent identical User-Agent collisions and reject cookie tampering (`tests/sl01_20_hardening.test.ts` PASS).

4. **Session Hardening & Cookie Safety (`server/crypto.ts`, `server/app.ts`, `server/authRoutes.ts`):**
   - `parseCookies()` catches malformed `%` sequences without throwing `URIError`.
   - Remember-Me sessions are hard-capped at `240` minutes (`tests/phase02_master.test.ts` INT-01 PASS).
   - Password changes / resets revoke active sessions (`passwordChangedAt` guard) and force re-login across instances (`tests/totp_persistence_multi_instance.test.ts`, `tests/persistence_password.test.ts` PASS).
   - Legacy Firebase ID-token bridge helpers fail closed (`410`) and never persist JWTs in `sessionStorage` or TOTP secrets in `localStorage` (`tests/phase2_auth_and_sync.test.ts`, `tests/sl01_20_hardening.test.ts` PASS).

---

## Remaining Unverified Production Checks
- Production Vercel environment secrets (`SESSION_SECRET`, `TOTP_ENCRYPTION_KEY`, `DATA_ENCRYPTION_KEY`, `FAST2SMS_API_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`) and live Fast2SMS OTP delivery are **NOT VERIFIED** from sandbox and require owner verification in Vercel Dashboard / PowerShell.
