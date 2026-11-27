import { Injectable, Logger } from '@nestjs/common';
import { ApiException } from '../../common/errors/api-exception';
import { AppConfigService } from '../../config/app-config.service';
import { IntegrationSettingsStore } from '../system-settings/integrations_admin_manage.service';

/**
 * The automatic check of an operator's bank account: Razorpay's fund account validation (a
 * "penny drop": Razorpay sends Re 1 to the account and reports whether it is active and the
 * name the bank has for it). It needs PAYMENT_GATEWAY=razorpay, the Razorpay keys, and the
 * RazorpayX account number the Re 1 is sent from (Settings, Integrations, Razorpay).
 *
 * With the development gateway, or without those settings, no automatic check runs and the
 * screens say so: nothing is pretended. The full account number is sent only to Razorpay,
 * never logged and never returned.
 */

export type AutomaticCheckUnavailable =
  /** PAYMENT_GATEWAY=development: no gateway, so no automatic check. */
  | 'DEVELOPMENT_GATEWAY'
  /** Razorpay chosen but its keys are not saved or it is switched off. */
  | 'NOT_CONFIGURED'
  /** Keys saved, but no RazorpayX account number to send the Re 1 from. */
  | 'NO_PAYOUT_ACCOUNT';

export type AutomaticCheckAvailability =
  | { available: true; gateway: 'razorpay' }
  | { available: false; gateway: 'razorpay' | 'development'; reason: AutomaticCheckUnavailable };

/** What Razorpay said about the account. */
export interface GatewayBankCheck {
  /** Razorpay's validation id (fav_...), to ask again while it is still running. */
  validationId: string;
  /** PENDING: still running. ACTIVE: the account exists and takes money. INVALID: it does not. FAILED: the check itself failed. */
  status: 'PENDING' | 'ACTIVE' | 'INVALID' | 'FAILED';
  /** The account holder name the bank has (to compare with the name the operator typed). */
  registeredName: string | null;
  checkedAt: Date;
}

/** Razorpay's answer, as much of it as we read. */
interface ValidationAnswer {
  id?: string;
  status?: string;
  results?: { account_status?: string | null; registered_name?: string | null };
  error?: { description?: string };
}

export type FetchFn = typeof fetch;

/** Razorpay's validation answer as our check (exported for unit tests). */
export function checkOf(answer: ValidationAnswer, at: Date): GatewayBankCheck {
  if (!answer.id) throw new Error('Razorpay gave no validation id');
  const accountStatus = answer.results?.account_status ?? null;
  const status: GatewayBankCheck['status'] =
    answer.status === 'completed'
      ? accountStatus === 'active'
        ? 'ACTIVE'
        : 'INVALID'
      : answer.status === 'failed'
        ? 'FAILED'
        : 'PENDING';
  return {
    validationId: answer.id,
    status,
    registeredName: answer.results?.registered_name?.trim() || null,
    checkedAt: at,
  };
}

@Injectable()
export class BankAccountCheckService {
  private readonly logger = new Logger(BankAccountCheckService.name);
  /** Replaced in tests; the real one talks to api.razorpay.com. */
  fetchFn: FetchFn = (input, init) => fetch(input, init);

  constructor(
    private readonly config: AppConfigService,
    private readonly settings: IntegrationSettingsStore,
  ) {}

  async availability(): Promise<AutomaticCheckAvailability> {
    if (this.config.get('PAYMENT_GATEWAY') !== 'razorpay') {
      return { available: false, gateway: 'development', reason: 'DEVELOPMENT_GATEWAY' };
    }
    const { enabled, values } = await this.settings.effective('razorpay');
    if (!enabled || !values.keyId || !values.keySecret) {
      return { available: false, gateway: 'razorpay', reason: 'NOT_CONFIGURED' };
    }
    if (!values.payoutAccountNumber) {
      return { available: false, gateway: 'razorpay', reason: 'NO_PAYOUT_ACCOUNT' };
    }
    return { available: true, gateway: 'razorpay' };
  }

  /** Starts a penny drop for this account. */
  async start(account: {
    holderName: string;
    accountNumber: string;
    ifsc: string;
    contactName: string;
    operatorId: string;
  }): Promise<GatewayBankCheck> {
    const { auth, payoutAccountNumber } = await this.credentials();
    const answer = await this.call('https://api.razorpay.com/v1/fund_accounts/validations', auth, {
      method: 'POST',
      body: JSON.stringify({
        account_number: payoutAccountNumber,
        fund_account: {
          account_type: 'bank_account',
          bank_account: {
            name: account.holderName,
            ifsc: account.ifsc,
            account_number: account.accountNumber,
          },
          contact: {
            name: account.contactName,
            type: 'vendor',
            reference_id: account.operatorId,
          },
        },
        amount: 100,
        currency: 'INR',
        notes: { purpose: 'Abra operator bank account check', operatorId: account.operatorId },
      }),
    });
    return checkOf(answer, new Date());
  }

  /** Asks Razorpay again about a check that was still running. */
  async refresh(validationId: string): Promise<GatewayBankCheck> {
    const { auth } = await this.credentials();
    const answer = await this.call(
      `https://api.razorpay.com/v1/fund_accounts/validations/${encodeURIComponent(validationId)}`,
      auth,
      { method: 'GET' },
    );
    return checkOf(answer, new Date());
  }

  private async credentials(): Promise<{ auth: string; payoutAccountNumber: string }> {
    const availability = await this.availability();
    if (!availability.available) {
      throw new ApiException(
        'INVALID_STATE_TRANSITION',
        'The automatic bank account check is not available: Razorpay is not set up for it.',
      );
    }
    const { values } = await this.settings.effective('razorpay');
    return {
      auth: `Basic ${Buffer.from(`${values.keyId}:${values.keySecret}`).toString('base64')}`,
      payoutAccountNumber: values.payoutAccountNumber ?? '',
    };
  }

  private async call(
    url: string,
    auth: string,
    init: { method: 'GET' | 'POST'; body?: string },
  ): Promise<ValidationAnswer> {
    let response: Response;
    try {
      response = await this.fetchFn(url, {
        ...init,
        headers: { 'Content-Type': 'application/json', Authorization: auth },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ApiException(
        'PAYMENT_PROVIDER_UNAVAILABLE',
        'Razorpay could not be reached for the bank account check. Please try again.',
      );
    }
    const body = (await response.json().catch(() => ({}))) as ValidationAnswer;
    if (!response.ok) {
      // Razorpay's own words, never the account number (it is not in the error)
      this.logger.warn({ status: response.status }, 'Razorpay refused the bank account check');
      throw new ApiException(
        'PAYMENT_PROVIDER_UNAVAILABLE',
        `Razorpay refused the bank account check${body.error?.description ? `: ${body.error.description}` : '.'}`,
      );
    }
    return body;
  }
}
