import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { type SystemRoleKey } from '../../rbac/roles/system-roles';
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import {
  buildNetwork,
  catalogueApi,
  clearCatalogue,
  type Network,
} from '../../trips/tests/catalogue-e2e.support';
import { runId } from '../../trips/tests/discovery-e2e.fixture';
import { addBankProof, removeBankProofs } from './bank-proof.e2e-support';

const API = '/api/v1';

interface Caller {
  tokens: Tokens;
  email?: string;
}

interface OperatorDetail {
  id: string;
  status: string;
  payout: {
    mode: string;
    bank: {
      holderName: string;
      accountLast4: string;
      ifsc: string;
      status: string;
      method: string | null;
      note: string | null;
    } | null;
  };
}

/** Payout mode and bank verification on the operator detail page (Phase 1 step 7). */
describe('Operators payout e2e', () => {
  let context: AuthTestContext;
  let network: Network;
  let admin: Caller;
  let support: Caller;
  let owner: Caller;
  let superAdmin: Caller;

  const call = (caller: Caller) => ({
    get: (path: string) =>
      client(context)
        .get(`${API}${path}`)
        .set(...bearer(caller.tokens)),
    post: (path: string, body: object = {}) =>
      client(context)
        .post(`${API}${path}`)
        .set(...bearer(caller.tokens))
        .send(body),
    put: (path: string, body: object = {}) =>
      client(context)
        .put(`${API}${path}`)
        .set(...bearer(caller.tokens))
        .send(body),
  });
  const signIn = (roleKey: SystemRoleKey, operatorId?: string): Promise<Caller> =>
    seedAndSignIn(context, {
      roleKeys: [roleKey],
      ...(operatorId ? { operatorId: new Types.ObjectId(operatorId) } : {}),
    });
  const detail = async (id: string) =>
    dataOf<OperatorDetail>(await call(admin).get(`/admin/operators/${id}`).expect(200));
  const outboxOf = (aggregateId: string) =>
    context.connection
      .collection<{ type: string; payload: Record<string, unknown> }>('outbox_events')
      .find({ aggregateId })
      .toArray();
  const auditOf = async (id: string) =>
    dataOf<{ action: string; reason?: string; after: Record<string, unknown> }[]>(
      await call(superAdmin).get(`/audit-logs?entityId=${id}&pageSize=50`).expect(200),
    );

  beforeAll(async () => {
    context = await createAuthTestApp();
    await clearCatalogue(context);
    superAdmin = await signIn('SUPER_ADMIN');
    network = await buildNetwork(catalogueApi(context, superAdmin), `${runId}pay`);
    admin = await signIn('ADMIN');
    support = await signIn('SUPPORT');
    owner = await signIn('OPERATOR_ADMIN', network.operator.id);
  }, 180_000);

  afterAll(async () => {
    await clearCatalogue(context);
    await context.close();
  }, 60_000);

  describe('payout mode and bank verification', () => {
    const bankOf = (accountNumber: string) => ({
      holderName: 'Test Operator Pvt Ltd',
      accountNumberEncrypted: `v1.not.a.real.${accountNumber}`,
      accountLast4: accountNumber.slice(-4),
      ifsc: 'HDFC0001234',
      status: 'PENDING',
      addedAt: new Date(),
    });
    const operators = () => context.connection.collection('operators');
    const reset = (bank?: object, payoutMode = 'MANUAL') =>
      operators().updateOne(
        { _id: new Types.ObjectId(network.operator.id) },
        bank ? { $set: { bank, payoutMode } } : { $unset: { bank: '' }, $set: { payoutMode } },
      );

    it('starts manual with no bank account, and never shows the full number', async () => {
      await reset();
      const before = await detail(network.operator.id);
      expect(before.payout).toEqual({ mode: 'MANUAL', bank: null });
      await reset(bankOf('123456789012'));
      const after = await detail(network.operator.id);
      expect(after.payout.bank).toMatchObject({ accountLast4: '9012', status: 'PENDING' });
      expect(JSON.stringify(after)).not.toContain('123456789012');
      expect(JSON.stringify(after)).not.toContain('accountNumberEncrypted');
    });

    it('refuses automatic payouts until the bank account is verified', async () => {
      const id = network.operator.id;
      await reset(bankOf('123456789012'));
      expect(
        (await call(admin).put(`/admin/operators/${id}/payout-mode`, { mode: 'AUTO_SPLIT' }))
          .status,
      ).toBe(409);
      expect(
        (await call(admin).put(`/admin/operators/${id}/payout-mode`, { mode: 'WRONG' })).status,
      ).toBe(400);
      expect((await detail(id)).payout.mode).toBe('MANUAL');
    });

    it('shows the Verify window everything to compare, and never the full number', async () => {
      const id = network.operator.id;
      await reset(bankOf('123456789012'));
      await removeBankProofs(context.connection, id);
      const empty = dataOf<{
        proofFiles: unknown[];
        bank: Record<string, unknown>;
        ifscLookup: { available: boolean };
        automaticCheck: { available: boolean; gateway: string; reason?: string; result: unknown };
        operatorName: string;
        companyName: string;
      }>(await call(admin).get(`/admin/operators/${id}/bank/check`).expect(200));
      expect(empty.proofFiles).toEqual([]);
      expect(empty.bank).toMatchObject({
        holderName: 'Test Operator Pvt Ltd',
        accountLast4: '9012',
        maskedAccountNumber: 'XXXX XXXX 9012',
        ifsc: 'HDFC0001234',
        ifscBankCode: 'HDFC',
        ifscBranchCode: '001234',
        status: 'PENDING',
      });
      expect(empty.ifscLookup).toEqual({ available: false });
      // The development gateway: no automatic check ran, and it says so
      expect(empty.automaticCheck).toEqual({
        available: false,
        gateway: 'development',
        reason: 'DEVELOPMENT_GATEWAY',
        result: null,
      });
      expect(JSON.stringify(empty)).not.toContain('123456789012');
      expect(JSON.stringify(empty)).not.toContain('accountNumberEncrypted');
      // Nothing to pretend: the automatic check is refused
      expect((await call(admin).post(`/admin/operators/${id}/bank/check`)).status).toBe(409);
      // Only approvers may look
      expect((await call(support).get(`/admin/operators/${id}/bank/check`)).status).toBe(403);

      await addBankProof(context.connection, id, 'cheque.pdf');
      const withProof = dataOf<{ proofFiles: Array<{ name: string; mimeType: string }> }>(
        await call(admin).get(`/admin/operators/${id}/bank/check`).expect(200),
      );
      expect(withProof.proofFiles).toEqual([
        expect.objectContaining({ name: 'cheque.pdf', mimeType: 'application/pdf' }),
      ]);
    });

    it('refuses Verify without the tick, without a note, or without a bank proof', async () => {
      const id = network.operator.id;
      await reset(bankOf('123456789012'));
      await removeBankProofs(context.connection, id);
      const verify = (body: object) => call(admin).post(`/admin/operators/${id}/bank/verify`, body);
      // no note
      expect((await verify({ outcome: 'VERIFIED', proofChecked: true })).status).toBe(400);
      // no tick
      const noTick = await verify({ outcome: 'VERIFIED', note: 'Looks fine' });
      expect(noTick.status).toBe(400);
      expect(JSON.stringify(noTick.body)).toContain('checked the bank proof');
      // no proof uploaded
      const noProof = await verify({ outcome: 'VERIFIED', note: 'Looks fine', proofChecked: true });
      expect(noProof.status).toBe(409);
      expect(JSON.stringify(noProof.body)).toContain('bank proof');
      expect((await detail(id)).payout.bank?.status).toBe('PENDING');
    });

    it('verifies the account with the proof, the tick and a note, audits who and when, and tells the owner; only once', async () => {
      const id = network.operator.id;
      await reset(bankOf('123456789012'));
      await removeBankProofs(context.connection, id);
      const proofId = await addBankProof(context.connection, id);
      const verified = dataOf<OperatorDetail>(
        await call(admin)
          .post(`/admin/operators/${id}/bank/verify`, {
            outcome: 'VERIFIED',
            note: 'Name matches the cancelled cheque',
            proofChecked: true,
          })
          .expect(200),
      );
      expect(verified.payout.bank).toMatchObject({
        status: 'VERIFIED',
        // The development gateway ran no automatic check: a person checked it
        method: 'MANUAL',
        note: 'Name matches the cancelled cheque',
      });
      const stored = await operators().findOne<{
        bank?: { proofFileId?: Types.ObjectId; verifiedBy?: Types.ObjectId; verifiedAt?: Date };
      }>({ _id: new Types.ObjectId(id) });
      expect(String(stored?.bank?.proofFileId)).toBe(proofId);
      expect(stored?.bank?.verifiedBy).toBeDefined();
      expect(stored?.bank?.verifiedAt).toBeInstanceOf(Date);
      expect(
        (
          await call(admin).post(`/admin/operators/${id}/bank/verify`, {
            outcome: 'FAILED',
            note: 'Second try',
          })
        ).status,
      ).toBe(409);
      const audit = await auditOf(id);
      const entry = audit.find((row) => row.action === 'operator.bank-verified');
      expect(entry).toMatchObject({ reason: 'Name matches the cancelled cheque' });
      expect(entry?.after).toMatchObject({ bankStatus: 'VERIFIED', proofFileId: proofId });
      expect((await outboxOf(id)).map((event) => event.type)).toContain('operator.bank-verified');
    });

    it('then lets payouts be automatic, and back to manual, each audited', async () => {
      const id = network.operator.id;
      // Automatic needs Razorpay Route switched on in Payout and fees
      const settings = context.connection.collection('payout_settings');
      await settings.deleteMany({});
      const routeOff = await call(admin).put(`/admin/operators/${id}/payout-mode`, {
        mode: 'AUTO_SPLIT',
      });
      expect(routeOff.status).toBe(409);
      expect(JSON.stringify(routeOff.body)).toContain('Razorpay Route is switched off');
      await settings.insertOne({ key: 'platform', razorpayRoute: true });
      const auto = dataOf<OperatorDetail>(
        await call(admin)
          .put(`/admin/operators/${id}/payout-mode`, { mode: 'AUTO_SPLIT' })
          .expect(200),
      );
      expect(auto.payout.mode).toBe('AUTO_SPLIT');
      const manual = dataOf<OperatorDetail>(
        await call(admin).put(`/admin/operators/${id}/payout-mode`, { mode: 'MANUAL' }).expect(200),
      );
      expect(manual.payout.mode).toBe('MANUAL');
      const changes = (await auditOf(id)).filter(
        (entry) => entry.action === 'operator.payout-mode-changed',
      );
      expect(changes).toHaveLength(2);
    });

    it('a failed check tells the owner why and returns an automatic operator to manual', async () => {
      const id = network.operator.id;
      await reset({ ...bankOf('123456789012'), status: 'PENDING' });
      await operators().updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { 'bank.status': 'VERIFIED', payoutMode: 'AUTO_SPLIT' } },
      );
      // a verified account cannot be failed; it is changed by the owner (step 8) first
      expect(
        (
          await call(admin).post(`/admin/operators/${id}/bank/verify`, {
            outcome: 'FAILED',
            note: 'Late',
          })
        ).status,
      ).toBe(409);
      await operators().updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { 'bank.status': 'PENDING' } },
      );
      const failed = dataOf<OperatorDetail>(
        await call(admin)
          .post(`/admin/operators/${id}/bank/verify`, {
            outcome: 'FAILED',
            note: 'Account holder name does not match',
          })
          .expect(200),
      );
      expect(failed.payout).toMatchObject({
        mode: 'MANUAL',
        bank: { status: 'FAILED', note: 'Account holder name does not match' },
      });
      const event = (await outboxOf(id)).find((entry) => entry.type === 'operator.bank-failed');
      expect(event?.payload).toMatchObject({ reason: 'Account holder name does not match' });
    });

    it('cannot verify when no account was added, and is for approvers only', async () => {
      const id = network.operator.id;
      await reset();
      expect(
        (
          await call(admin).post(`/admin/operators/${id}/bank/verify`, {
            outcome: 'VERIFIED',
            note: 'Looks fine',
          })
        ).status,
      ).toBe(409);
      for (const caller of [support, owner]) {
        expect(
          (await call(caller).put(`/admin/operators/${id}/payout-mode`, { mode: 'MANUAL' })).status,
        ).toBe(403);
        expect(
          (
            await call(caller).post(`/admin/operators/${id}/bank/verify`, {
              outcome: 'VERIFIED',
              note: 'Fine',
            })
          ).status,
        ).toBe(403);
      }
    });
  });
});
