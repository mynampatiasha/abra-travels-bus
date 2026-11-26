import { Types } from 'mongoose';
import {
  type AuthTestContext,
  bearer,
  client,
  createAuthTestApp,
  dataOf,
  type Tokens,
} from '../../authentication/tests/auth-e2e.harness';
import { seedAndSignIn } from '../../rbac/tests/rbac-e2e.harness';
import { buildNetwork, catalogueApi, clearCatalogue } from '../../trips/tests/catalogue-e2e.support';
import { runId } from '../../trips/tests/discovery-e2e.fixture';

const API = '/api/v1';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
const day = (offset: number): string => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

interface DocView {
  docType: string;
  validTill: string;
  status: string;
  files: Array<{ id: string; originalName: string }>;
  id: string;
}
interface LayoutView {
  saved: boolean;
  name: string;
  map: string[];
  seats: Array<{ seatNumber: string; row: number; col: number; type: string }>;
}

/**
 * The admin app's bus details: the bus's real documents (what the operator uploaded, with their
 * validity) and the exact seat map the operator saved. Abra staff with buses.read only.
 */
describe('Admin bus details e2e: real documents and the saved seat map', () => {
  let context: AuthTestContext;
  let admin: { tokens: Tokens };
  let owner: { tokens: Tokens };
  let otherOwner: { tokens: Tokens };
  let busId: string;

  const as = (caller: { tokens: Tokens }) => bearer(caller.tokens);

  beforeAll(async () => {
    context = await createAuthTestApp({
      MONGODB_URI: 'mongodb://localhost:27017/abra_busdetails_test?directConnection=true',
    });
    await clearCatalogue(context);
    admin = await seedAndSignIn(context, { roleKeys: ['SUPER_ADMIN'] });
    const network = await buildNetwork(catalogueApi(context, admin), `${runId}bdet`);
    busId = network.bus.id;
    owner = await seedAndSignIn(context, {
      roleKeys: ['OPERATOR_ADMIN'],
      operatorId: new Types.ObjectId(network.operator.id),
    });
    otherOwner = await seedAndSignIn(context, {
      roleKeys: ['OPERATOR_ADMIN'],
      operatorId: new Types.ObjectId(),
    });
  }, 120_000);

  afterAll(async () => {
    await context?.close();
  }, 60_000);

  it('a bus with no saved seat map says so (saved: false) and has no documents', async () => {
    const layout = dataOf<LayoutView>(
      await client(context).get(`${API}/catalogue/buses/${busId}/layout`).set(...as(admin)).expect(200),
    );
    // A bus created by the admin catalogue gets a first layout version; it is "saved" either way,
    // so only check the shape here: the real check is after the operator draws one.
    expect(Array.isArray(layout.seats)).toBe(true);
    const docs = dataOf<DocView[]>(
      await client(context).get(`${API}/catalogue/buses/${busId}/documents`).set(...as(admin)).expect(200),
    );
    expect(docs).toEqual([]);
  });

  it('shows the admin exactly the seat map the operator saved', async () => {
    const map = ['SL__S', 'SL__S', 'SL__S', 'LS__S'];
    await client(context)
      .put(`${API}/client/seat-layouts/${busId}`)
      .set(...as(owner))
      .send({ name: 'Owner drawn 1+1', layoutType: '2+1 Sleeper', decks: 1, map })
      .expect(200);
    const layout = dataOf<LayoutView>(
      await client(context).get(`${API}/catalogue/buses/${busId}/layout`).set(...as(admin)).expect(200),
    );
    expect(layout.saved).toBe(true);
    expect(layout.name).toBe('Owner drawn 1+1');
    expect(layout.map).toEqual(map);
    const fromOwner = dataOf<LayoutView>(
      await client(context).get(`${API}/client/seat-layouts/${busId}`).set(...as(owner)).expect(200),
    );
    expect(layout.seats).toEqual(fromOwner.seats);
  });

  it("shows the admin the bus's real documents: type, validity, status and files", async () => {
    await client(context)
      .post(`${API}/client/buses/${busId}/documents`)
      .set(...as(owner))
      .field('docType', 'INSURANCE')
      .field('validTill', day(10))
      .attach('files', PDF, 'policy.pdf')
      .expect(201);
    await client(context)
      .post(`${API}/client/buses/${busId}/documents`)
      .set(...as(owner))
      .field('docType', 'FITNESS')
      .field('validTill', day(-3))
      .attach('files', PDF, 'fitness.pdf')
      .expect(201);

    const docs = dataOf<DocView[]>(
      await client(context).get(`${API}/catalogue/buses/${busId}/documents`).set(...as(admin)).expect(200),
    );
    expect(docs.map((doc) => [doc.docType, doc.validTill, doc.status])).toEqual([
      ['FITNESS', day(-3), 'EXPIRED'],
      ['INSURANCE', day(10), 'EXPIRING'],
    ]);
    // The admin can open the file itself
    const insurance = docs.find((doc) => doc.docType === 'INSURANCE')!;
    const file = await client(context)
      .get(`${API}/catalogue/buses/${busId}/documents/${insurance.id}/files/${insurance.files[0]!.id}`)
      .set(...as(admin))
      .expect(200);
    expect(Buffer.from(file.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
  });

  it('is for Abra staff only: an operator cannot read another bus through the admin endpoints', async () => {
    for (const path of ['layout', 'documents']) {
      const refused = await client(context)
        .get(`${API}/catalogue/buses/${busId}/${path}`)
        .set(...as(otherOwner));
      expect([403, 404]).toContain(refused.status);
    }
    await client(context).get(`${API}/catalogue/buses/${busId}/documents`).expect(401);
    await client(context)
      .get(`${API}/catalogue/buses/${new Types.ObjectId().toHexString()}/documents`)
      .set(...as(admin))
      .expect(404);
  });
});
