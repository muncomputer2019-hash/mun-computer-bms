import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { AddressInfo } from 'node:net';

import { CORE_USER_PROFILES, resolveCanonicalCoreProfile } from '../frontend/services/cloudSync';
import {
  exchangeFirebaseIdTokenForExpressSession,
  FirebaseSessionBridgeError,
  refreshExpressSessionFromFirebaseAuth,
} from '../frontend/services/firebaseSessionBridge';
import {
  getAuthToken,
  getCsrfToken,
  setAuthToken,
  setCsrfToken,
} from '../frontend/services/authTokenStorage';
import { runSafeAdditiveLocalMigration } from '../frontend/services/localMigrationService';
import {
  saveCustomerToFirestore,
  saveNewCustomerToFirestore,
} from '../frontend/services/customerFirestore';
import {
  saveApplicationToFirestore,
  savePaymentToFirestore,
} from '../frontend/services/erpFirestore';
import { saveCscOrderToFirestore } from '../frontend/services/cscFirestore';
import { saveFinanceRecordToFirestore } from '../frontend/services/financeFirestore';
import { UserProfile } from '../frontend/modules/types';
import { createApp } from '../server/app';
import { SecurityStore } from '../server/securityStore';

function makeUserProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: 1,
    userId: 'MC2627110001',
    fullName: 'SARMINA KHATUN',
    email: 'sarminakhatun482@gmail.com',
    role: 'ADMIN',
    isMasterAdmin: true,
    mobile: '+919735407045',
    address: 'Vill Mamudpur, PO Juginda, PS Domkal, Dist Murshidabad, West Bengal 742406',
    branch: 'Main Service Center',
    status: 'ACTIVE',
    mobileVerified: true,
    emailVerified: true,
    totpEnabled: true,
    mustChangePassword: false,
    avatarInitials: 'SK',
    permissions: {},
    ...overrides,
  };
}

test('Task 1: Admin and Manager role alignment enforces canonical IDs, emails, and UID conflict guard', async () => {
  assert.equal(CORE_USER_PROFILES.ADMIN.userId, 'MC2627110001');
  assert.equal(CORE_USER_PROFILES.ADMIN.email, 'sarminakhatun482@gmail.com');
  assert.equal(CORE_USER_PROFILES.ADMIN.role, 'ADMIN');
  assert.equal(CORE_USER_PROFILES.ADMIN.isMasterAdmin, true);
  assert.equal(CORE_USER_PROFILES.ADMIN.mobile, '+919735407045');

  assert.equal(CORE_USER_PROFILES.MANAGER.userId, 'MC2627110002');
  assert.equal(CORE_USER_PROFILES.MANAGER.email, 'mamunreja482@gmail.com');
  assert.equal(CORE_USER_PROFILES.MANAGER.role, 'MANAGER');
  assert.equal(CORE_USER_PROFILES.MANAGER.isMasterAdmin, false);
  assert.equal(CORE_USER_PROFILES.MANAGER.mobile, '+918101352105');

  const resolvedAdmin = resolveCanonicalCoreProfile(
    '1ftA1pw2Q5b1wxciGoSsNUqQPmF2',
    'SarminaKhatun482@gmail.com',
    'mc2627110001'
  );
  assert.equal(resolvedAdmin?.role, 'ADMIN');
  assert.equal(resolvedAdmin?.userId, 'MC2627110001');

  const resolvedManager = resolveCanonicalCoreProfile(
    'some-manager-uid',
    'MamunReja482@gmail.com',
    'mc2627110002'
  );
  assert.equal(resolvedManager?.role, 'MANAGER');
  assert.equal(resolvedManager?.userId, 'MC2627110002');
  assert.equal(resolvedManager?.isMasterAdmin, false);

  // Conflict guard: even if Firebase UID matches legacy MASTER_ADMIN_UID, Manager email NEVER promotes to ADMIN
  const conflictManager = resolveCanonicalCoreProfile(
    '1ftA1pw2Q5b1wxciGoSsNUqQPmF2',
    'mamunreja482@gmail.com',
    null
  );
  assert.equal(conflictManager?.role, 'MANAGER');
  assert.equal(conflictManager?.userId, 'MC2627110002');
  assert.equal(conflictManager?.isMasterAdmin, false);

  // Backend SecurityStore + /api/auth/firebase-session validation
  const store = new SecurityStore();
  const serverAdmin = store.findUserByUserId('MC2627110001');
  const serverManager = store.findUserByUserId('MC2627110002');
  assert.equal(serverAdmin?.role, 'ADMIN');
  assert.equal((serverAdmin?.email || '').toLowerCase(), 'sarminakhatun482@gmail.com');
  assert.equal(serverManager?.role, 'MANAGER');
  assert.equal((serverManager?.email || '').toLowerCase(), 'mamunreja482@gmail.com');

  const app = createApp(store, { enableRateLimit: false });
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, resolve));
  const baseUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

  try {
    const missingTokenRes = await fetch(`${baseUrl}/api/auth/firebase-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rememberMe: true }),
    });
    assert.equal(missingTokenRes.status, 410);

    const invalidTokenRes = await fetch(`${baseUrl}/api/auth/firebase-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ firebaseIdToken: 'not-a-valid-firebase-jwt', rememberMe: true }),
    });
    assert.equal(invalidTokenRes.status, 410);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

test('Task 2: Firebase session bridge helpers fail closed (410) without issuing tokens or touching sessionStorage', async () => {
  setAuthToken(null);
  setCsrfToken(null);

  let networkCalled = false;
  await assert.rejects(
    () =>
      exchangeFirebaseIdTokenForExpressSession({
        firebaseUser: {
          uid: 'uid-admin-1',
          isAnonymous: false,
          getIdToken: async () => 'mock-firebase-id-token-123',
        },
        rememberMe: true,
        fetchImpl: (async () => {
          networkCalled = true;
          return new Response('{}', { status: 200 });
        }) as typeof fetch,
      }),
    (err: unknown) =>
      err instanceof FirebaseSessionBridgeError &&
      err.status === 410 &&
      err.code === 'firebase_session_bridge_disabled'
  );
  assert.equal(networkCalled, false);
  assert.equal(getAuthToken(), null);
  assert.equal(getCsrfToken(), null);

  await assert.rejects(
    () =>
      refreshExpressSessionFromFirebaseAuth({
        firebaseUser: {
          uid: 'uid-admin-1',
          isAnonymous: false,
          getIdToken: async () => 'refreshed-firebase-token-456',
        },
        fetchImpl: (async () => {
          networkCalled = true;
          return new Response('{}', { status: 200 });
        }) as typeof fetch,
      }),
    (err: unknown) =>
      err instanceof FirebaseSessionBridgeError &&
      err.status === 410 &&
      err.code === 'firebase_session_bridge_disabled'
  );
  assert.equal(networkCalled, false);
});

test('Task 3: Automatic legacy migration is disabled and localStorage customer auto-upload triggers are removed', async () => {
  const adminUser = makeUserProfile({ role: 'ADMIN', userId: 'MC2627110001' });
  const managerUser = makeUserProfile({
    id: 2,
    role: 'MANAGER',
    userId: 'MC2627110002',
    email: 'mamunreja482@gmail.com',
    isMasterAdmin: false,
  });

  const autoAttempt = await runSafeAdditiveLocalMigration(adminUser);
  assert.match(autoAttempt.skippedReason || '', /Automatic legacy migration is disabled/i);
  assert.equal(autoAttempt.migrated.customers, 0);

  const partialForceAttempt = await runSafeAdditiveLocalMigration(adminUser, { force: true });
  assert.match(partialForceAttempt.skippedReason || '', /Automatic legacy migration is disabled/i);

  const managerAttempt = await runSafeAdditiveLocalMigration(managerUser, {
    force: true,
    manualAdminTrigger: true,
  });
  assert.match(managerAttempt.skippedReason || '', /restricted to Master Admin/i);

  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'frontend/App.tsx'), 'utf8');
  assert.equal(appSrc.includes('runSafeAdditiveLocalMigration'), false);
  assert.equal(appSrc.includes('loadCachedCustomers'), false);

  const crmSrc = fs.readFileSync(path.join(root, 'frontend/pages/erp/CustomersCrmPage.tsx'), 'utf8');
  assert.equal(crmSrc.includes('missingOnServer'), false);
  assert.equal(/syncCustomers\s*\(\s*(cached|fallbackCached|loadCachedCustomers)/.test(crmSrc), false);

  const wizardSrc = fs.readFileSync(path.join(root, 'frontend/pages/erp/ApplicationCreateWizard.tsx'), 'utf8');
  assert.equal(wizardSrc.includes('missingOnServer'), false);
  assert.equal(/syncCustomers\s*\(\s*(cached|localCached|loadCachedCustomers)/.test(wizardSrc), false);
});

test('Task 4 & Task 5: Silent Firestore write fallbacks are removed and critical writes fail loudly without client auth', async () => {
  const root = process.cwd();
  const servicesDir = path.join(root, 'frontend/services');
  const serviceFiles = fs
    .readdirSync(servicesDir)
    .filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));

  for (const file of serviceFiles) {
    const content = fs.readFileSync(path.join(servicesDir, file), 'utf8');
    assert.equal(
      content.includes('fallbackIfNoClientAuth'),
      false,
      `frontend/services/${file} must not contain fallbackIfNoClientAuth`
    );
  }

  // Critical writes must reject cleanly rather than pretending success when unauthenticated/unconfigured
  await assert.rejects(() =>
    saveCustomerToFirestore({
      id: 1,
      customerId: 'MCC-2026-27-000001',
      fullName: 'Test Customer',
      fatherOrHusbandName: '',
      dob: '',
      gender: 'Male',
      mobile: '9830112233',
      whatsapp: '9830112233',
      email: '',
      village: 'Domkal',
      postOffice: '',
      policeStation: '',
      district: 'Murshidabad',
      pinCode: '742303',
      presentAddress: 'Domkal',
      permanentAddress: 'Domkal',
      sameAsPresent: true,
      segment: 'Regular',
      crmTag: 'New',
      status: 'Active',
      verificationStatus: 'Consent Verified',
      mobileOtpVerifiedAt: null,
      consents: [],
      consentHistory: [],
      contactHistory: [],
      notesAndFollowUps: [],
      deletedAt: null,
      isArchived: false,
      createdBy: 'MC2627110001',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
  );

  await assert.rejects(() =>
    saveNewCustomerToFirestore({
      id: 1,
      customerId: 'MCC-2026-27-000002',
      fullName: 'Test New Customer',
      fatherOrHusbandName: '',
      dob: '',
      gender: 'Male',
      mobile: '9830112244',
      whatsapp: '9830112244',
      email: '',
      village: 'Domkal',
      postOffice: '',
      policeStation: '',
      district: 'Murshidabad',
      pinCode: '742303',
      presentAddress: 'Domkal',
      permanentAddress: 'Domkal',
      sameAsPresent: true,
      segment: 'Regular',
      crmTag: 'New',
      status: 'Active',
      verificationStatus: 'Consent Verified',
      mobileOtpVerifiedAt: null,
      consents: [],
      consentHistory: [],
      contactHistory: [],
      notesAndFollowUps: [],
      deletedAt: null,
      isArchived: false,
      createdBy: 'MC2627110001',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
  );

  await assert.rejects(() =>
    saveApplicationToFirestore({
      id: 1,
      applicationNo: 'MCA-2026-27-000001',
      customerId: 'MCC-2026-27-000001',
      serviceId: 'SRV-01',
      formData: {},
      status: 'Submitted',
      createdBy: 'MC2627110001',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as unknown as Parameters<typeof saveApplicationToFirestore>[0])
  );

  await assert.rejects(() =>
    savePaymentToFirestore({
      id: 1,
      transactionId: 'TXN-2026-27-000001',
      receiptNo: 'RCP-0001',
      applicationNo: 'MCA-2026-27-000001',
      customerId: 'MCC-2026-27-000001',
      customerName: 'Test Customer',
      serviceId: 'SRV-01',
      serviceName: 'PAN Card',
      counterCode: 'CNT-01',
      collectedBy: 'MC2627110001',
      paymentType: 'Full',
      paymentMethod: 'Cash',
      amount: 200,
      verificationStatus: 'Confirmed',
      verifiedBy: 'MC2627110001',
      recordedAt: new Date().toISOString(),
      notes: '',
    })
  );

  await assert.rejects(() =>
    saveCscOrderToFirestore({
      id: 'CSC-0001',
      orderId: 'CSC-0001',
      customerId: 'MCC-2026-27-000001',
      customerName: 'Test Customer',
      mobile: '9830112233',
      serviceCode: 'CSC-TEST',
      serviceName: 'Test Service',
      category: 'CSC',
      govtFee: 50,
      cscFee: 50,
      discount: 0,
      totalAmount: 100,
      paidAmount: 100,
      dueAmount: 0,
      paymentMode: 'Cash',
      status: 'Submitted',
      operatorId: 'MC2627110001',
      operatorName: 'SARMINA KHATUN',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as never)
  );

  await assert.rejects(() =>
    saveFinanceRecordToFirestore('vouchers', 'VCH-0001', {
      voucherNo: 'VCH-0001',
      amount: 500,
    })
  );

  // Phase 3: .env.example documents optional blank override keys without hardcoded secrets,
  // while firebase-applet-config.json, client resolvedFirebaseConfig, and server Admin config target appmuncomputerorg / (default)
  const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  for (const key of [
    'FIREBASE_PROJECT_ID',
    'FIREBASE_DATABASE_ID',
    'FIREBASE_STORAGE_BUCKET',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_DATABASE_ID',
    'VITE_FIREBASE_STORAGE_BUCKET',
  ]) {
    assert.match(
      envExample,
      new RegExp(`^${key}=\\s*$`, 'm'),
      `.env.example must declare ${key}= as an optional blank override`
    );
  }
  const nonCommentLines = envExample
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  assert.ok(nonCommentLines.length > 0, '.env.example must declare template entries');
  for (const line of nonCommentLines) {
    assert.match(
      line,
      /^[A-Z][A-Z0-9_]*=$/,
      `.env.example entry "${line}" must keep an empty override value without secrets or hardcoded IDs`
    );
  }
  assert.equal(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|AIza[0-9A-Za-z_-]{20,}/i.test(envExample),
    false,
    '.env.example must never contain private keys or API key values'
  );

  const rawAppletConfig = fs.readFileSync(path.join(root, 'firebase-applet-config.json'), 'utf8');
  const appletConfig = JSON.parse(rawAppletConfig) as Record<string, string>;
  assert.ok(appletConfig.projectId && !appletConfig.projectId.includes('placeholder'), 'firebase-applet-config.json projectId must be populated');
  assert.ok(appletConfig.authDomain && appletConfig.authDomain.includes('.firebaseapp.com'), 'firebase-applet-config.json authDomain must be valid');
  assert.ok(appletConfig.storageBucket, 'firebase-applet-config.json storageBucket must be populated');
  assert.ok(appletConfig.firestoreDatabaseId && appletConfig.firestoreDatabaseId !== 'remixed-firestore-database-id', 'firebase-applet-config.json firestoreDatabaseId must be valid');
  assert.ok(appletConfig.apiKey, 'firebase-applet-config.json apiKey must be populated');
  assert.ok(appletConfig.messagingSenderId, 'firebase-applet-config.json messagingSenderId must be populated');
  assert.ok(appletConfig.appId, 'firebase-applet-config.json appId must be populated');

  const expectedBucket = appletConfig.storageBucket || `${appletConfig.projectId}.firebasestorage.app`;

  // Verify old project/database IDs are removed from active runtime configuration files
  const activeRuntimeFiles = [
    'firebase-applet-config.json',
    'frontend/services/firebase.ts',
    'server/firebaseAdminDb.ts',
    'server/app.ts',
  ];
  for (const rel of activeRuntimeFiles) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.equal(
      /graphic-tea-xlczw|ai-studio-remixmuncomputer|725274783581/i.test(content),
      false,
      `${rel} must not contain old project/database runtime references`
    );
  }

  // Verify only frontend/services/firebase.ts initializes Firebase App or Firestore on frontend
  for (const file of serviceFiles) {
    if (file === 'firebase.ts') continue;
    const content = fs.readFileSync(path.join(servicesDir, file), 'utf8');
    assert.equal(
      /\b(getFirestore|initializeApp)\s*\(/.test(content),
      false,
      `frontend/services/${file} must reuse db/firebaseApp from ./firebase rather than calling getFirestore/initializeApp`
    );
  }

  const {
    db: clientDb,
    firebaseApp: clientApp,
    getFirebaseRuntimeDiagnostics,
    resolvedFirebaseConfig,
  } = await import('../frontend/services/firebase');
  const { getResolvedFirebaseAdminConfig } = await import('../server/firebaseAdminDb');

  assert.equal(resolvedFirebaseConfig.projectId, appletConfig.projectId);
  assert.equal(resolvedFirebaseConfig.firestoreDatabaseId, appletConfig.firestoreDatabaseId);
  assert.ok(clientApp, 'Primary FirebaseApp must be initialized');
  assert.ok(clientDb, 'Default Firestore instance must be initialized');
  assert.equal(clientDb.app, clientApp, 'Firestore instance must bind to primary FirebaseApp');

  const clientDiag = getFirebaseRuntimeDiagnostics();
  assert.equal(clientDiag.projectId, appletConfig.projectId);
  assert.equal(clientDiag.firestoreDatabaseId, appletConfig.firestoreDatabaseId);

  const adminDiag = getResolvedFirebaseAdminConfig();
  assert.equal(adminDiag.projectId, appletConfig.projectId);
  assert.equal(adminDiag.firestoreDatabaseId, appletConfig.firestoreDatabaseId);
  assert.equal(adminDiag.storageBucket, expectedBucket);
  assert.equal(clientDiag.projectId, adminDiag.projectId);
  assert.equal(clientDiag.firestoreDatabaseId, adminDiag.firestoreDatabaseId);
});

test('Task 6: Applet config fallback works when env vars are empty, explicit env overrides work, and client/admin align', () => {
  const root = process.cwd();
  const appletConfig = JSON.parse(fs.readFileSync(path.join(root, 'firebase-applet-config.json'), 'utf8')) as Record<string, string>;
  const expectedBucket = appletConfig.storageBucket || `${appletConfig.projectId}.firebasestorage.app`;

  const runProbe = (envOverrides: Record<string, string>) => {
    const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
    for (const k of [
      'FIREBASE_PROJECT_ID',
      'FIREBASE_DATABASE_ID',
      'FIREBASE_STORAGE_BUCKET',
      'FIREBASE_SERVICE_ACCOUNT_JSON',
      'FIREBASE_CLIENT_EMAIL',
      'FIREBASE_PRIVATE_KEY',
      'GOOGLE_CLOUD_PROJECT',
      'GCP_PROJECT',
      'VITE_FIREBASE_PROJECT_ID',
      'VITE_FIREBASE_DATABASE_ID',
      'VITE_FIREBASE_STORAGE_BUCKET',
    ]) {
      cleanEnv[k] = '';
    }
    Object.assign(cleanEnv, envOverrides);
    const script = [
      "import { getResolvedFirebaseAdminConfig } from './server/firebaseAdminDb';",
      "import { getFirebaseRuntimeDiagnostics, resolvedFirebaseConfig } from './frontend/services/firebase';",
      'const admin = getResolvedFirebaseAdminConfig();',
      'const client = getFirebaseRuntimeDiagnostics();',
      'console.log(JSON.stringify({ admin, client, resolvedFirebaseConfig }));',
    ].join(' ');
    const out = execFileSync(process.execPath, ['--import', 'tsx', '-e', script], {
      cwd: root,
      env: cleanEnv,
      encoding: 'utf8',
    });
    return JSON.parse(out.trim()) as {
      admin: { projectId: string; firestoreDatabaseId: string; storageBucket: string };
      client: { projectId: string; firestoreDatabaseId: string; storageBucket: string };
      resolvedFirebaseConfig: { projectId: string; firestoreDatabaseId: string; storageBucket: string };
    };
  };

  // 1. Empty env vars fall back to firebase-applet-config.json with aligned client/admin config
  const fallback = runProbe({});
  assert.equal(fallback.admin.projectId, appletConfig.projectId);
  assert.equal(fallback.admin.firestoreDatabaseId, appletConfig.firestoreDatabaseId);
  assert.equal(fallback.admin.storageBucket, expectedBucket);
  assert.equal(fallback.resolvedFirebaseConfig.projectId, appletConfig.projectId);
  assert.equal(fallback.resolvedFirebaseConfig.firestoreDatabaseId, appletConfig.firestoreDatabaseId);
  assert.equal(fallback.client.projectId, fallback.admin.projectId);
  assert.equal(fallback.client.firestoreDatabaseId, fallback.admin.firestoreDatabaseId);
  assert.equal(fallback.client.storageBucket, fallback.admin.storageBucket);

  // 2. Explicit "(default)" env value resolves cleanly to "(default)"
  const explicitDefaultDb = runProbe({
    FIREBASE_DATABASE_ID: '(default)',
  });
  assert.equal(explicitDefaultDb.admin.projectId, appletConfig.projectId);
  assert.equal(explicitDefaultDb.admin.firestoreDatabaseId, '(default)');

  // 3. Explicit FIREBASE_* environment overrides still take precedence over firebase-applet-config.json
  const adminOverride = runProbe({
    FIREBASE_PROJECT_ID: 'custom-erp-override',
    FIREBASE_DATABASE_ID: 'custom-erp-db',
    FIREBASE_STORAGE_BUCKET: 'custom-erp-override.firebasestorage.app',
  });
  assert.equal(adminOverride.admin.projectId, 'custom-erp-override');
  assert.equal(adminOverride.admin.firestoreDatabaseId, 'custom-erp-db');
  assert.equal(adminOverride.admin.storageBucket, 'custom-erp-override.firebasestorage.app');

  // 4. Secondary VITE_FIREBASE_* fallback env overrides work in Admin config when FIREBASE_* is blank
  const viteEnvOverride = runProbe({
    VITE_FIREBASE_PROJECT_ID: 'vite-override-proj',
    VITE_FIREBASE_DATABASE_ID: 'vite-override-db',
  });
  assert.equal(viteEnvOverride.admin.projectId, 'vite-override-proj');
  assert.equal(viteEnvOverride.admin.firestoreDatabaseId, 'vite-override-db');
  assert.equal(viteEnvOverride.admin.storageBucket, 'vite-override-proj.firebasestorage.app');
});
