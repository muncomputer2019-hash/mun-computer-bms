# BLOCKED ITEMS — OWNER APPROVAL & EXECUTION REQUIRED

Per `AGENTS.md` §3 and Master Prompt Rule 1, the actions below are **BLOCKED — OWNER APPROVAL REQUIRED** or **NOT VERIFIED** from the local AI Studio sandbox. All owner-side verification commands are provided for **Windows PowerShell** scoped to `C:\Users\Mamun\Downloads\MUN-COMPUTER-ERP-GITHUB-REFERENCE`.

---

## 1. Run Real Java Firebase Emulator Rules & Firestore Integration Tests (`NOT VERIFIED`)
- **Reason Blocked:** No Java JDK/JRE (`java`) binary is available in the sandbox container.
- **Files Requiring Emulator:**
  - `tests/firestore.rules.emulator.test.ts`
  - `tests/storage.rules.emulator.test.ts`
  - `tests/real_firestore_emulator_integration.test.ts`
- **Owner Windows PowerShell Verification Command (after ensuring JDK 21 + `firebase-tools`):**
```powershell
Set-Location C:\Users\Mamun\Downloads\MUN-COMPUTER-ERP-GITHUB-REFERENCE
npx firebase-tools emulators:exec --only firestore,storage --project demo-mun-erp "npx tsx --test tests/firestore.rules.emulator.test.ts tests/storage.rules.emulator.test.ts tests/real_firestore_emulator_integration.test.ts"
```

---

## 2. Production Vercel Environment Secret & Deployment Gate (`BLOCKED — OWNER APPROVAL REQUIRED`)
- **Reason Blocked:** Sandbox has no Vercel CLI session and modifying/deploying Vercel environment variables or deployments requires explicit owner approval (`AGENTS.md` §3).
- **Critical Check Before Deploying Fixes:** Now that hardcoded fallback cryptographic keys are removed from `server/crypto.ts`, confirm `SESSION_SECRET`, `TOTP_ENCRYPTION_KEY`, `DATA_ENCRYPTION_KEY`, `FAST2SMS_API_KEY`, and `FIREBASE_SERVICE_ACCOUNT_JSON` are present in Vercel Production (`VITE_FIREBASE_*` remains frozen unless explicitly unlocked).
- **Owner Windows PowerShell Verification Command (Secret Names Only — No Values Printed):**
```powershell
Set-Location C:\Users\Mamun\Downloads\MUN-COMPUTER-ERP-GITHUB-REFERENCE
npx vercel env ls production | Select-String -Pattern "SESSION_SECRET|TOTP_ENCRYPTION_KEY|DATA_ENCRYPTION_KEY|FAST2SMS_API_KEY|FIREBASE_SERVICE_ACCOUNT_JSON|PREVIOUS"
```

---

## 3. Production Firebase Rules Verification & Deployment (`BLOCKED — OWNER APPROVAL REQUIRED`)
- **Reason Blocked:** Deploying `firestore.rules` or `storage.rules` or reading live `appmuncomputerorg` documents/IAM requires explicit owner authorization (`AGENTS.md` §3).
- **Owner Windows PowerShell Verification & Deployment (Run ONLY if rules verification/promotion is explicitly approved):**
```powershell
Set-Location C:\Users\Mamun\Downloads\MUN-COMPUTER-ERP-GITHUB-REFERENCE
npx firebase-tools use appmuncomputerorg
npx firebase-tools firestore:indexes --project appmuncomputerorg
# Only after explicit approval and emulator pass:
# npx firebase-tools deploy --only firestore:rules,storage --project appmuncomputerorg
```

---

## 4. Transitive `exceljs` -> `unzipper` High Advisory (`BLOCKED — OWNER APPROVAL REQUIRED`)
- **Details:** `npm audit --audit-level=high` reports 2 transitive `high` advisories in `unzipper` (a dependency of `exceljs@4.4.0`), with `0` critical advisories. `exceljs` is already at the latest `4.4.0` release and is used exclusively server-side (`server/reports/`) to generate `.xlsx` workbooks (`writeBuffer()`), never to extract untrusted zip files. Resolving via `npm audit fix --force` would break/downgrade `exceljs` (`BLOCKED` unless owner approves replacing `exceljs` with an alternative `.xlsx` writer).

---

## 5. Git Commit & Push After Owner Review (`BLOCKED — OWNER APPROVAL REQUIRED`)
- **Reason Blocked:** `AGENTS.md` §3 forbids unauthorized `git push` or repository history changes. Review diffs against `/.backups/20261210T054550Z/` locally before committing:
```powershell
Set-Location C:\Users\Mamun\Downloads\MUN-COMPUTER-ERP-GITHUB-REFERENCE
git status
npm test
npm run lint
npm run build
```

---

## 6. Post-Deploy Production Live Smoke Probe (Read-Only After Owner Deployment)
```powershell
Invoke-RestMethod -Uri "https://app.muncomputer.org/api/health" | ConvertTo-Json -Depth 4
```
Verify `ready: true`, `firebaseFirestoreConnected: true`, `firebaseStorageConnected: false`, `firebaseAuthRemoved: true`, `encryptionConfigValid: true`, and `fast2smsConfigured: true`.
