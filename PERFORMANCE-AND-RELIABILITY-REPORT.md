# PERFORMANCE AND RELIABILITY REPORT

**Runtime Target:** Node.js `22.x` + Express + Vite `8.4.0` React SPA + Vercel Serverless (`api/index.js` -> `api/_serverHandler.cjs`)  
**Verification Scope:** Measured in **LOCAL** build, serverless smoke checks, localhost HTTP probes, and concurrency/rate-limit/hydration tests. Live Vercel cold starts and `appmuncomputerorg` Firestore latencies remain **NOT VERIFIED**.

---

## Build, Bundling & Startup Metrics (`LOCAL`)

| Artifact / Stage | Measured Output | Notes |
| :--- | :--- | :--- |
| `vite build` (`2044` modules) | `2.50s` (`dist/index.html` `7.12 kB` / `1.99 kB` gzip) | `dist/assets/index-gTP3ywYN.js` `3,930.95 kB` (`888.08 kB` gzip) |
| Server Serverless Bundle (`api/_serverHandler.cjs`) | `3.9 MB` (`243ms`) | `npm run smoke:serverless` CJS & ESM handler checks PASS (`function`) |
| Standalone Production Server (`dist/server.cjs`) | `2.4 MB` (`118ms`) | `"start": "NODE_ENV=production node dist/server.cjs"` |
| Localhost `/api/health`, `/api/auth/config`, `/api/auth/captcha`, `/api/erp/customers`, `/api/auth/login`, `/` | All expected status codes (`200` / `401` / `410`) in `<6s` total probe sweep | Zero secret leakage in responses |

---

## Reliability Fixes & Verified Strengths

1. **Lazy Hydration Consistency Without Cold-Start Bloat (`server/app.ts` Fixed):**
   - Cold startup continues to defer heavy archive/QA collections (`includeDeferredArchives: false` in `ensureColdHydratedFn`) so normal logins, health checks, and customer CRM queries incur zero unnecessary Firestore collection scans (`tests/phase2_auth_and_sync.test.ts` Gate B Task 6-8 PASS).
   - Fixed the reliability gap where `/api/*/reports/export/*`, `/api/*/reports/schedules/:scheduleCode/run`, `/api/csc/reports/generate`, `/api/*/security/restore/execute`, and `/api/v1/security/purge-demo-data` bypassed `createLazyHydrationMiddleware`, ensuring deferred collections hydrate before mutations commit (`tests/phase12_part3_blockers.test.ts` PASS).

2. **Cross-Instance Concurrency & Hash-Diffed Firestore Writes:**
   - Per-store SHA-256 doc hash caching (`committedDocHashes`) transmits only changed/created/deleted documents per domain commit, keeping Firestore write amplification bounded (`server/firestoreRepo.ts`).
   - Verified `50` parallel atomic `MCYYFFMMSSSS` User ID allocations + `20` concurrent OTP logins cleanly in `tests/phase02_master.test.ts` (`PERF-01` PASS).
   - Distributed operation locks (`withOperationLock` + `firestore_operation_locks`) prevent concurrent backup/restore races across instances (`tests/phase12_multi_instance.test.ts`, `tests/phase12_part3_blockers.test.ts` PASS).

3. **Rate Limiter Memory & Timeout Safeguards (`server/rateLimiter.ts`):**
   - `BoundedMemoryRateLimitBackend` caps buckets at `5,000` entries to prevent unbounded heap growth.
   - `FirestoreCleanupCoordinator` throttles expired rate-limit cleanup and caps batch deletes at `25` docs.
   - Firestore init/transaction timeouts fail closed (`503` + `Retry-After`) with zero unhandled promise rejections (`tests/step5_rate_limit_and_ip.test.ts` Subtest 19 PASS).

4. **Malformed Input & ID Collision Resilience (`server/crypto.ts`, `server/cscRoutes.ts` Fixed):**
   - `parseCookies()` safely handles corrupted `%`-encodings without crashing request middleware (`tests/audit_regression_fixes.test.ts` PASS).
   - CSC quick-create customer IDs switched from `Date.now()` to sequential `erpStore.nextNumericId('customer')`.

---

## Performance Observations / Optimization Backlog (Non-Blocking)
- **Main Client Chunk Size (`3.93 MB` / `888.08 kB` gzip):** Vite warns that `index-*.js` exceeds `500 kB`, and `usersFirestore.ts` / `runtimeSync.ts` have mixed static + dynamic imports preventing split chunks. Recommend future route-level `React.lazy()` + manual chunking of `jspdf`/`html2canvas`/`exceljs` (owner-scheduled UI optimization; left untouched to preserve `LOGIN-DESIGN-LOCK.md` and avoid unrequested frontend refactoring).
- **Vite `__dirname` Warning:** `vite.config.ts:10` triggers a deprecation notice for future Vite native config loader (`__dirname` -> `import.meta.dirname`). Non-breaking on Vite `8.4.0`.
