import { Types } from 'mongoose';
import { InviteClientDto } from '../dto/onboarding.dto';
import { hashToken, InvitationsService } from '../services/invitations.service';
import { type StoredInvitation } from '../repositories/invitation.repository';

/**
 * Decision 1 and 2 of the easy-sharing change: the owner's mobile number is optional, stored and
 * audited, and the set-password link goes back to the staff member who invites or resends (also in
 * production) so they can copy it or send it on WhatsApp or by email; nothing else carries it.
 */

type Stored = StoredInvitation;

function build(options: { production: boolean }) {
  const rows: Stored[] = [];
  const audits: Array<Record<string, unknown>> = [];
  const invitations = {
    insert: jest.fn((invitation: Omit<Stored, '_id'>) => {
      const row = { _id: new Types.ObjectId(), createdAt: new Date(), ...invitation } as Stored;
      rows.push(row);
      return Promise.resolve({ ...row });
    }),
    update: jest.fn((id: Types.ObjectId, _status: string, set: Partial<Stored>) => {
      const row = rows.find((candidate) => candidate._id.equals(id));
      if (!row) return Promise.resolve(null);
      Object.assign(row, set);
      return Promise.resolve({ ...row });
    }),
    findById: jest.fn((id: string) =>
      Promise.resolve(rows.find((row) => row._id.toHexString() === id) ?? null),
    ),
    list: jest.fn(() =>
      Promise.resolve({ items: rows.map((row) => ({ ...row })), total: rows.length }),
    ),
  };
  const submissions = { insertOne: jest.fn(() => Promise.resolve({})) };
  const operators = {
    insertOne: jest.fn(() => Promise.resolve({ _id: new Types.ObjectId() })),
  };
  const users = { findByLoginIdentifier: jest.fn(() => Promise.resolve(null)) };
  const email = { send: jest.fn(() => Promise.resolve()) };
  const config = {
    isProduction: options.production,
    get: (key: string) => (key === 'CLIENT_PORTAL_URL' ? 'https://portal.abra.test/' : ''),
  };
  const transactions = { run: <T>(work: (session: unknown) => Promise<T>) => work({}) };
  const auditor = {
    record: jest.fn((entry: Record<string, unknown>) => {
      audits.push(entry);
      return Promise.resolve();
    }),
  };
  const service = new InvitationsService(
    invitations as never,
    submissions as never,
    operators as never,
    users as never,
    {} as never,
    {} as never,
    email as never,
    config as never,
    transactions as never,
    auditor as never,
  );
  return { service, rows, audits, email };
}

const actor = { userId: new Types.ObjectId().toHexString() } as never;
const client = {} as never;
const base = {
  companyName: 'Sri Balaji Travels',
  ownerName: 'Ravi Kumar',
  email: 'ravi@balaji.test',
};

const tokenOf = (url: string | undefined) =>
  new URL(`${url}`.replace('/#/', '/')).searchParams.get('token') ?? '';

describe('operator invitation sharing', () => {
  it('without a mobile number: no phone is stored and the link comes back to the inviter', async () => {
    const { service, rows, audits } = build({ production: false });
    const view = await service.invite(actor, base, client);
    expect(view.phone).toBeNull();
    expect(rows[0]!.phone).toBeUndefined();
    expect(audits[0]!.after).toEqual({
      companyName: base.companyName,
      email: base.email,
      ownerName: base.ownerName,
    });
    expect(view.inviteUrl).toMatch(/^https:\/\/portal\.abra\.test\/#\/accept-invite\?token=/);
  });

  it('with a mobile number: it is stored in E.164 form, shown and audited', async () => {
    const { service, rows, audits } = build({ production: false });
    const parsed = InviteClientDto.zodSchema.parse({ ...base, phone: '98765 43210' });
    const view = await service.invite(actor, parsed, client);
    expect(rows[0]!.phone).toBe('+919876543210');
    expect(view.phone).toBe('+919876543210');
    expect((audits[0]!.after as Record<string, unknown>).phone).toBe('+919876543210');
  });

  it('returns the link to the inviter with the production configuration too', async () => {
    const { service, rows } = build({ production: true });
    const view = await service.invite(actor, base, client);
    expect(view.inviteUrl).toContain('/#/accept-invite?token=');
    // Only the hash of the link's token is stored
    expect(rows[0]!.tokenHash).toBe(hashToken(tokenOf(view.inviteUrl)));
    expect(JSON.stringify(rows)).not.toContain(tokenOf(view.inviteUrl));
  });

  it('keeps the link out of the list and the audit trail', async () => {
    const { service, audits } = build({ production: true });
    const view = await service.invite(actor, base, client);
    const token = tokenOf(view.inviteUrl);
    const listed = await service.list({ page: 1, pageSize: 20 });
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]).not.toHaveProperty('inviteUrl');
    expect(JSON.stringify(listed)).not.toContain(token);
    expect(JSON.stringify(audits)).not.toContain(token);
  });

  it('resending makes a fresh link (the old one stops working) and gives it to the inviter', async () => {
    const { service, rows } = build({ production: true });
    const first = await service.invite(actor, base, client);
    const again = await service.resend(actor, first.id, client);
    expect(again.inviteUrl).toBeTruthy();
    expect(again.inviteUrl).not.toBe(first.inviteUrl);
    expect(rows[0]!.tokenHash).toBe(hashToken(tokenOf(again.inviteUrl)));
    expect(rows[0]!.tokenHash).not.toBe(hashToken(tokenOf(first.inviteUrl)));
  });

  it('still returns the link when the email could not be sent', async () => {
    const { service, email } = build({ production: true });
    email.send.mockImplementationOnce(() => Promise.reject(new Error('down')));
    const view = await service.invite(actor, base, client);
    expect(view.emailStatus).toBe('FAILED');
    expect(view.inviteUrl).toContain('token=');
  });
});

describe('invite form validation', () => {
  const parse = (phone: unknown) => InviteClientDto.zodSchema.safeParse({ ...base, phone });

  it('accepts no number, a 10-digit Indian mobile and +91 numbers', () => {
    expect(InviteClientDto.zodSchema.safeParse(base).success).toBe(true);
    expect(parse('9876543210').data?.phone).toBe('+919876543210');
    expect(parse('+919876543210').data?.phone).toBe('+919876543210');
  });

  it.each(['12345', '5876543210', '98765432101', 'abcdefghij', ''])('refuses %p', (phone) => {
    expect(parse(phone).success).toBe(false);
  });
});
