# DATABASE INTEGRITY & RULE 1 DATA PRESERVATION REPORT

**Primary Persistent Store:** Cloud Firestore (`appmuncomputerorg`, DB `(default)`) via Firebase Admin SDK (`server/firebaseAdminDb.ts`, `server/firestoreRepo.ts`)  
**Rule 1 Compliance Status:** **VERIFIED SAFE** — Zero customer, application, financial, ledger, invoice, receipt, or TOTP records were deleted, overwritten, migrated destructively, or replaced during this audit.

---

## Data Protection & Schema Guarantees Verified

1. **Legacy Base64 Photographs & Customer Records (`Rule 1` / `AGENTS.md` §2):**
   - Legacy inline/Base64 customer photos and photo lookup fallbacks (`profilePhotoUrl`, `passportPhotoUrl`, `photoBase64`, fallback resolvers) were left intact (`tests/pvc_card_and_service_persistence.test.ts` & `tests/mun_workflow_updates.test.ts` PASS).
   - Malformed legacy customer documents during cold hydration are quarantined non-destructively in memory (`quarantinedCustomerDocs`, security alert raised) rather than overwritten or deleted (`server/firestoreRepo.ts:2902`, `3964-3994`).
2. **Admin & Manager Protection & Account Records:**
   - Core Admin (`MC2627110001` / `SARMINA KHATUN`) and Manager (`MC2627110002` / `MAMUN REJA`) records remain protected against blank overwrites and deletion (`tests/mun_workflow_updates.test.ts` PASS).
   - Automatic client-side `localStorage` auto-upload / legacy migration hooks remain disabled (`tests/phase2_auth_and_sync.test.ts` Task 3 PASS).
3. **Sequential Customer Numeric ID Allocation (`server/cscRoutes.ts` Fixed):**
   - Replaced `id: Date.now()` in CSC customer quick-create with `erpStore.nextNumericId('customer')`, eliminating numeric ID collision risks under concurrent writes (`tests/csc.test.ts` PASS).
4. **Atomic Multi-Batch Write Journaling, Rollback & Cold-Start Guards:**
   - `server/app.ts` captures pre-request domain snapshots (`captureDomainSnapshots`) and runs `restoreDomainSnapshots` + `onFirestoreRollback` hooks on any Firestore write failure, returning `503` instead of allowing split-brain memory/Firestore drift.
   - `hydratedAnchors` (`server/firestoreRepo.ts:2823`) prevents unhydrated cold serverless instances from overwriting `departments`, `sequences`, `systemSecurityConfig`, `deletedRecords`, `systemBackups`, and `phase08_backup_bundles`.
   - Distributed multi-batch journals (`firestore_operation_journals`) roll back or cleanly recover interrupted cross-collection commits (`tests/master_audit_security_and_journal.test.ts`, `tests/phase12_data_integrity.test.ts` PASS).
5. **CRITICAL Lazy-Hydration Data-Loss Fix (`server/app.ts:4087-4169` Fixed):**
   - **Root Cause Found:** Because `ensureColdHydratedFn` defers `report_blobs`, `backup_bundles`, and `qa_registry` via `deferredCollectionsSkipped`, `commitDomainToFirestore()` skipped `reportArchiveBlobs`, `reportArchiveBlobChunks`, and `qa*` collections whenever an endpoint mutated them without passing through the corresponding `createLazyHydrationMiddleware`.
   - **Impact Closed:** Newly exported PDF/Excel/CSV archived reports and `FULL` disaster restores no longer silently drop encrypted archive blobs or QA collections on Firestore commit.
   - **Verified By:** `tests/phase12_part3_blockers.test.ts` (all 5 subtests including 18-module exact SHA-256 reconciliation before backup, after mutation, after `FULL` restore, and after fresh cold hydration — PASS).
6. **Chunked Blob & Sharded Bundle Verification (`400,000`-byte shard threshold / `4.5 MB` cap):**
   - Missing, out-of-order, or SHA-256-tampered chunks fail closed with `503` (`FIRESTORE_CHUNK_MISSING`, `FIRESTORE_CHUNK_ORDER_INVALID`, `FIRESTORE_CHUNK_CORRUPT`) rather than silently omitting data (`tests/phase12_document_storage.test.ts`, `tests/phase12_part3_blockers.test.ts` PASS).
7. **SQL Schema Artifacts (`database/migrations/`, `database/schema/`):**
   - Static SQL migration artifacts (`001`–`010`) remain repository reference files; runtime persistence in the active web/Vercel architecture uses Cloud Firestore + local encrypted backup/runtime snapshots (`ENABLE_FIREBASE_STORAGE = false`).

---

## Environment Verification Summary
- **LOCAL (`MockFirestore` & Temp Disk Snapshots):** **VERIFIED SAFE** (`phase12_data_integrity.test.ts`, `phase12_part3_blockers.test.ts`, `phase12_backup_restore.test.ts`, `phase12_cold_start.test.ts`, `runtime_persistence_sync.test.ts` — all PASS).
- **PRODUCTION (`appmuncomputerorg` `(default)`):** **NOT VERIFIED** from sandbox (no production SA credentials or Firebase CLI write authorization; protected under `AGENTS.md` §3).
