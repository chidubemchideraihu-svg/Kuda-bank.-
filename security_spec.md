# Security Specification & Payload-First TDD

## 1. Data Invariants

1. **Global Account Isolation**: A user can only read or update their own `/users/{uid}` profile, `/wallets/{uid}` balance, and subcollections (`notifications`, `beneficiaries`, `activity`).
2. **Authoritative Zero-Trust Balances**: A user wallet can only be created with `balanceKobo === 0`, `totalCreditsKobo === 0`, and `totalDebitsKobo === 0`. Only an active `finance_admin` or `super_admin` may update `/wallets/{uid}`.
3. **Deferred Debit Transfer Integrity**: Standard users may only create `/transactions/{txId}` with `direction === 'debit'`, `status === 'Processing'`, `balanceDeducted === false`, `deductedAmountKobo === 0`, `refunded === false`, `amountKobo > 0`, and `amountKobo <= wallets/{uid}.balanceKobo`. Doc ID must equal `idempotencyKey`.
4. **No Self-Assigned Roles**: Users cannot create or update `/admins/{uid}` documents or alter `role` / `status` / `accountNumber` on `/users/{uid}`.
5. **Email Spoofing Guard**: Bootstrapped super admin (`ihumeziechidera36@gmail.com`) and all write operations require `request.auth.token.email_verified == true`.
6. **Immutable Financial Ledger & Audit Logs**: `auditLogs` are append-only (no updates or deletes by anyone, including super admins). Transaction identity fields (`userId`, `amountKobo`, `direction`, `reference`, `idempotencyKey`, `createdAt`) cannot be altered after creation.
7. **PII Isolation**: `/accountDirectory/{accountNumber}` stores only `accountNumber`, `userId`, `displayName`, `bankName`, and `updatedAt` (no email, phone, balance, or role). List queries are denied on `/accountDirectory`, `/users`, and `/wallets` for non-admins.
8. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Fake Initial Balance**: User calls `setDoc('/wallets/{uid}', { balanceKobo: 5000000, ... })` → Expected: `PERMISSION_DENIED`.
2. **Self-Balance Modification**: User calls `updateDoc('/wallets/{uid}', { balanceKobo: 9999999 })` → Expected: `PERMISSION_DENIED`.
3. **Self-Role Escalation (Admin Creation)**: User calls `setDoc('/admins/{uid}', { role: 'super_admin', active: true })` → Expected: `PERMISSION_DENIED`.
4. **Shadow Field Injection on Profile**: User adds `{ isVerified: true, isAdmin: true }` to `/users/{uid}` → Expected: `PERMISSION_DENIED`.
5. **Unverified Admin Email Spoof**: Caller with `email: 'ihumeziechidera36@gmail.com'` and `email_verified: false` tries to read `/users` or write `/wallets` → Expected: `PERMISSION_DENIED`.
6. **Insufficient Funds Bypass**: User with `balanceKobo: 50` creates `/transactions/{txId}` with `amountKobo: 10000` → Expected: `PERMISSION_DENIED`.
7. **Instant Fake Credit**: User creates `/transactions/{txId}` with `direction: 'credit'` or `status: 'Completed'` → Expected: `PERMISSION_DENIED`.
8. **Cross-User Read (PII Leak)**: User A calls `getDoc('/users/{userB}')` or `getDocs('/users')` → Expected: `PERMISSION_DENIED`.
9. **Cross-User Transaction Scraping**: User A calls `getDocs(collection(db, 'transactions'))` without `where('userId', '==', uid)` → Expected: `PERMISSION_DENIED`.
10. **Audit Log Tampering**: Even a `super_admin` attempts `updateDoc` or `deleteDoc` on `/auditLogs/{logId}` → Expected: `PERMISSION_DENIED`.
11. **Path / ID Poisoning**: Caller attempts `setDoc('/transactions/' + 'a'.repeat(500), ...)` → Expected: `PERMISSION_DENIED`.
12. **Support Admin Financial Escalation**: A `support_admin` attempts to modify `/wallets/{uid}` or change `/transactions/{txId}` status → Expected: `PERMISSION_DENIED`.
