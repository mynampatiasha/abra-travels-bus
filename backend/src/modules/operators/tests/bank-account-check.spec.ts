import { BankAccountCheckService, checkOf } from '../bank_account_check.service';

/** Settings and config stand-ins: only what the service reads. */
function serviceWith(
  gateway: string,
  razorpay: { enabled: boolean; values: Record<string, string | undefined> },
) {
  const config = { get: (name: string) => (name === 'PAYMENT_GATEWAY' ? gateway : undefined) };
  const settings = { effective: () => Promise.resolve(razorpay) };
  return new BankAccountCheckService(config as never, settings as never);
}

const configured = {
  enabled: true,
  values: {
    keyId: 'rzp_test_abcdefgh',
    keySecret: 'secret-secret',
    payoutAccountNumber: '7878780080316316',
  },
};

describe('automatic bank account check (Razorpay fund account validation)', () => {
  it('says plainly when no automatic check can run', async () => {
    expect(await serviceWith('development', configured).availability()).toEqual({
      available: false,
      gateway: 'development',
      reason: 'DEVELOPMENT_GATEWAY',
    });
    expect(
      await serviceWith('razorpay', {
        enabled: true,
        values: { keyId: 'rzp_test_abcdefgh' },
      }).availability(),
    ).toMatchObject({ available: false, reason: 'NOT_CONFIGURED' });
    expect(
      await serviceWith('razorpay', {
        enabled: true,
        values: { keyId: 'rzp_test_abcdefgh', keySecret: 'secret-secret' },
      }).availability(),
    ).toMatchObject({ available: false, reason: 'NO_PAYOUT_ACCOUNT' });
    expect(await serviceWith('razorpay', configured).availability()).toEqual({
      available: true,
      gateway: 'razorpay',
    });
  });

  it('reads Razorpay answers: active, invalid, failed and still running', () => {
    const at = new Date('2026-11-26T10:00:00Z');
    expect(
      checkOf(
        {
          id: 'fav_1',
          status: 'completed',
          results: { account_status: 'active', registered_name: ' Kaveri Express ' },
        },
        at,
      ),
    ).toEqual({
      validationId: 'fav_1',
      status: 'ACTIVE',
      registeredName: 'Kaveri Express',
      checkedAt: at,
    });
    expect(
      checkOf({ id: 'fav_2', status: 'completed', results: { account_status: 'invalid' } }, at)
        .status,
    ).toBe('INVALID');
    expect(checkOf({ id: 'fav_3', status: 'failed' }, at).status).toBe('FAILED');
    expect(checkOf({ id: 'fav_4', status: 'created' }, at)).toMatchObject({
      status: 'PENDING',
      registeredName: null,
    });
  });

  it('sends the account to Razorpay only, from the RazorpayX account, Re 1', async () => {
    const service = serviceWith('razorpay', configured);
    const calls: Array<{ url: string; init: RequestInit }> = [];
    service.fetchFn = (url, init) => {
      calls.push({ url: url as string, init: init! });
      return Promise.resolve(
        new Response(JSON.stringify({ id: 'fav_9', status: 'created' }), { status: 200 }),
      );
    };
    const check = await service.start({
      holderName: 'Kaveri Express Pvt Ltd',
      accountNumber: '123456789012',
      ifsc: 'HDFC0001234',
      contactName: 'Kaveri Express',
      operatorId: '65f000000000000000000001',
    });
    expect(check).toMatchObject({ validationId: 'fav_9', status: 'PENDING' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.razorpay.com/v1/fund_accounts/validations');
    const body = JSON.parse(calls[0]!.init.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      account_number: '7878780080316316',
      amount: 100,
      currency: 'INR',
      fund_account: {
        account_type: 'bank_account',
        bank_account: {
          name: 'Kaveri Express Pvt Ltd',
          ifsc: 'HDFC0001234',
          account_number: '123456789012',
        },
      },
    });
  });

  it('a Razorpay refusal is a clear error, and nothing is checked without settings', async () => {
    const service = serviceWith('razorpay', configured);
    service.fetchFn = () =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { description: 'Invalid IFSC' } }), { status: 400 }),
      );
    await expect(service.refresh('fav_1')).rejects.toThrow('Invalid IFSC');
    const off = serviceWith('development', configured);
    off.fetchFn = () => {
      throw new Error('must not be called');
    };
    await expect(off.refresh('fav_1')).rejects.toThrow('not available');
  });
});
