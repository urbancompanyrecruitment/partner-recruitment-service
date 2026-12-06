import type { App } from '../src/buildApp.js';
import { execute, pool, query } from '../src/common/db/index.js';
import {
  addAggregator,
  api,
  closeDatabase,
  createApp,
  createRecruiterAccount,
  createVerifiedPartner,
  DEFAULT_AGGREGATOR,
  DEFAULT_PRIMARY_PHONE,
  importVerification,
  loginAdmin,
  partnerCookie,
  prepareDatabase,
  resetDatabase,
  signUp,
} from './helpers.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const daysFromNow = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

const dayFirst = (isoDate: string): string => {
  const [year, month, day] = isoDate.split('-');

  return `${Number(day)}/${Number(month)}/${year}`;
};

const SECOND_PHONE = '+95 9876 1111';

const THIRD_PHONE = '+95 9876 2222';

describe('orientation date, hubs and candidate date requests', () => {
  let app: App;
  let admin: Record<string, string>;
  let alex: Awaited<ReturnType<typeof createRecruiterAccount>>;
  let jamie: Awaited<ReturnType<typeof createRecruiterAccount>>;
  let alexAggregator: string;
  let partnerId: string;

  const lock = (cookie: Record<string, string>, id = partnerId) => api(app, { method: 'POST', url: `/api/recruiter/partners/${id}/lock`, cookie });

  const place = (startDate = daysFromNow(1)) =>
    api(app, { method: 'POST', url: `/api/recruiter/partners/${partnerId}/placement`, cookie: alex.cookie, payload: { aggregatorId: alexAggregator, startDate } });

  const putDate = (cookie: Record<string, string>, startDate: string, id = partnerId) =>
    api(app, { method: 'PUT', url: `/api/recruiter/partners/${id}/start-date`, cookie, payload: { startDate } });

  const putHub = (cookie: Record<string, string>, hubName: string, id = partnerId) =>
    api(app, { method: 'PUT', url: `/api/recruiter/partners/${id}/hub`, cookie, payload: { hubName } });

  const decide = (cookie: Record<string, string>, decision: string, requestedStartDate: string) =>
    api(app, { method: 'POST', url: `/api/recruiter/partners/${partnerId}/start-date-request`, cookie, payload: { decision, requestedStartDate } });

  const requestDate = (cookie: Record<string, string>, startDate: string) =>
    api(app, { method: 'POST', url: '/api/partner/placement/start-date-request', cookie, payload: { startDate } });

  const myLock = async (id = partnerId) =>
    (await api(app, { method: 'GET', url: '/api/recruiter/locks', cookie: alex.cookie })).json().find((item: { partner: { id: string } }) => item.partner.id === id);

  const latestNotice = async (cookie: Record<string, string>) =>
    (await api(app, { method: 'GET', url: '/api/partner/notifications', cookie })).json().notifications[0];

  const upload = (rows: Array<[string, string, string]>) =>
    api(app, {
      method: 'POST',
      url: '/api/recruiter/candidate-updates',
      cookie: alex.cookie,
      payload: { fileName: 'my-candidates.csv', rows: rows.map(([candidateId, orientationDate, hubName]) => ({ candidateId, orientationDate, hubName })) },
    });

  beforeAll(async () => {
    await prepareDatabase();

    app = await createApp();
  });

  beforeEach(async () => {
    await resetDatabase();

    admin = await loginAdmin(app);
    alex = await createRecruiterAccount(app, admin, 'alex@brightpath.sg');
    jamie = await createRecruiterAccount(app, admin, 'jamie@horizon.sg');
    alexAggregator = await addAggregator(app, admin, alex.id);
    partnerId = await createVerifiedPartner(app, admin, DEFAULT_PRIMARY_PHONE);
  });

  afterAll(async () => {
    await app.close();

    await closeDatabase();
  });

  it('lets the placing recruiter change the orientation date and the hub until the candidate joins', async () => {
    await lock(alex.cookie);
    await place();

    expect((await putDate(jamie.cookie, daysFromNow(2))).json().error.code).toBe('NOT_LOCK_OWNER');
    expect((await putDate(alex.cookie, '2020-01-01')).json().error.code).toBe('INVALID_START_DATE');
    expect((await putDate(alex.cookie, dayFirst(daysFromNow(2)))).json().error.code).toBe('VALIDATION_FAILED');
    expect((await putDate(alex.cookie, '2030-02-30')).json().error.code).toBe('VALIDATION_FAILED');
    expect((await putDate(alex.cookie, daysFromNow(1))).json()).toEqual({ outcome: 'unchanged' });

    const changed = await putDate(alex.cookie, daysFromNow(2));
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toEqual({ outcome: 'updated', previousStartDate: daysFromNow(1), startDate: daysFromNow(2) });
    expect((await myLock()).lock.startDate).toBe(daysFromNow(2));
    expect(await latestNotice(await partnerCookie(app))).toMatchObject({ type: 'start_date', data: { startDate: daysFromNow(2), outcome: 'changed' } });

    expect((await putHub(alex.cookie, 'Jurong West')).json()).toMatchObject({ outcome: 'updated' });
    expect((await myLock()).partner.hubName).toBe('Jurong West');
    expect((await putHub(jamie.cookie, 'Bedok')).json().error.code).toBe('NOT_LOCK_OWNER');
    expect((await putHub(alex.cookie, '')).json().error.code).toBe('VALIDATION_FAILED');

    const audits = await query(pool, "SELECT actor_type, data FROM audit_logs WHERE action IN ('lock.start_date_changed', 'partner.hub_updated') ORDER BY id");
    expect(audits.map(row => [row.actor_type, row.data.to])).toEqual([
      ['recruiter', daysFromNow(2)],
      ['recruiter', 'Jurong West'],
    ]);

    await api(app, { method: 'POST', url: `/api/admin/partners/${partnerId}/mark-joined`, cookie: admin });

    expect((await putDate(alex.cookie, daysFromNow(3))).json().error.code).toBe('CANDIDATE_JOINED');
    expect((await putHub(alex.cookie, 'Bedok')).json().error.code).toBe('CANDIDATE_JOINED');
    expect((await putHub(alex.cookie, 'Jurong West')).json()).toEqual({ outcome: 'unchanged' });
  });

  it('lets the business team set a hub by hand, except for a candidate who failed verification', async () => {
    const putAdminHub = (hubName: string, id = partnerId) =>
      api(app, { method: 'PUT', url: `/api/admin/partners/${id}/hub`, cookie: admin, payload: { hubName } });

    const set = await putAdminHub(' Tampines ');
    expect(set.statusCode).toBe(200);
    expect(set.json().hubName).toBe('Tampines');
    expect((await putAdminHub('')).json().error.code).toBe('VALIDATION_FAILED');
    expect((await api(app, { method: 'PUT', url: `/api/admin/partners/${partnerId}/hub`, cookie: alex.cookie, payload: { hubName: 'X' } })).statusCode).toBe(401);

    await lock(alex.cookie);

    expect((await myLock()).partner.hubName).toBe('Tampines');

    const audits = await query(pool, "SELECT actor_type, data FROM audit_logs WHERE action = 'partner.hub_updated'");
    expect(audits.map(row => [row.actor_type, row.data])).toEqual([['admin', { from: null, to: 'Tampines' }]]);

    const failed = await signUp(app, { primaryPhone: '+95 9876 5555' });
    await importVerification(app, admin, [['+95 9876 5555', 'false']]);
    expect((await putAdminHub('Bedok', failed.json().partner.id)).json().error.code).toBe('INVALID_TRANSITION');
  });

  it('allows a hub while the lock is live, the date only after placement, and nothing once the lock is released', async () => {
    await lock(alex.cookie);

    expect((await putHub(alex.cookie, 'Tampines')).json()).toMatchObject({ outcome: 'updated' });
    expect((await putDate(alex.cookie, daysFromNow(2))).json().error.code).toBe('START_DATE_NOT_EDITABLE');

    await api(app, { method: 'POST', url: `/api/recruiter/partners/${partnerId}/release`, cookie: alex.cookie });

    expect((await putHub(alex.cookie, 'Bedok')).json().error.code).toBe('LOCK_EXPIRED');
  });

  it('lets a placed candidate request a new date that only their recruiter can accept or reject', async () => {
    const candidate = await partnerCookie(app);

    expect((await api(app, { method: 'GET', url: '/api/partner/placement', cookie: candidate })).json()).toEqual({ placement: null });
    expect((await requestDate(candidate, daysFromNow(3))).json().error.code).toBe('START_DATE_NOT_EDITABLE');
    expect((await api(app, { method: 'GET', url: '/api/partner/placement' })).statusCode).toBe(401);

    await lock(alex.cookie);
    await place();

    expect((await api(app, { method: 'GET', url: '/api/partner/placement', cookie: candidate })).json()).toEqual({
      placement: { startDate: daysFromNow(1), aggregatorName: DEFAULT_AGGREGATOR, canRequestChange: true },
    });
    expect((await requestDate(candidate, daysFromNow(1))).json().error.code).toBe('START_DATE_UNCHANGED');
    expect((await requestDate(candidate, '2020-01-01')).json().error.code).toBe('INVALID_START_DATE');

    expect((await requestDate(candidate, daysFromNow(3))).json().placement.requestedStartDate).toBe(daysFromNow(3));
    expect((await requestDate(candidate, daysFromNow(4))).json().placement.requestedStartDate).toBe(daysFromNow(4));
    expect((await myLock()).lock.requestedStartDate).toBe(daysFromNow(4));

    expect((await decide(alex.cookie, 'accept', daysFromNow(3))).json().error.code).toBe('START_DATE_REQUEST_CHANGED');
    expect((await decide(jamie.cookie, 'accept', daysFromNow(4))).json().error.code).toBe('NOT_LOCK_OWNER');

    const accepted = await decide(alex.cookie, 'accept', daysFromNow(4));
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().startDate).toBe(daysFromNow(4));
    expect(accepted.json().requestedStartDate).toBeUndefined();
    expect(await latestNotice(candidate)).toMatchObject({ type: 'start_date', data: { startDate: daysFromNow(4), outcome: 'request_accepted' } });
    expect((await decide(alex.cookie, 'accept', daysFromNow(4))).json().error.code).toBe('START_DATE_REQUEST_CHANGED');

    await requestDate(candidate, daysFromNow(5));

    const rejected = await decide(alex.cookie, 'reject', daysFromNow(5));
    expect(rejected.json()).toMatchObject({ startDate: daysFromNow(4) });
    expect(rejected.json().requestedStartDate).toBeUndefined();
    expect(await latestNotice(candidate)).toMatchObject({
      type: 'start_date',
      data: { startDate: daysFromNow(4), requestedStartDate: daysFromNow(5), outcome: 'request_rejected' },
    });

    await requestDate(candidate, daysFromNow(6));
    await putDate(alex.cookie, daysFromNow(7));
    expect((await myLock()).lock).toMatchObject({ startDate: daysFromNow(7) });
    expect((await myLock()).lock.requestedStartDate).toBeUndefined();

    const actions = await query(pool, "SELECT action, actor_type FROM audit_logs WHERE action LIKE 'lock.start_date%' ORDER BY id");
    expect(actions.map(row => `${row.actor_type}:${row.action}`)).toEqual([
      'partner:lock.start_date_change_requested',
      'partner:lock.start_date_change_requested',
      'recruiter:lock.start_date_changed',
      'partner:lock.start_date_change_requested',
      'recruiter:lock.start_date_request_rejected',
      'partner:lock.start_date_change_requested',
      'recruiter:lock.start_date_changed',
    ]);

    await api(app, { method: 'POST', url: `/api/admin/partners/${partnerId}/mark-joined`, cookie: admin });

    expect((await api(app, { method: 'GET', url: '/api/partner/placement', cookie: candidate })).json().placement.canRequestChange).toBe(false);
    expect((await requestDate(candidate, daysFromNow(9))).json().error.code).toBe('START_DATE_NOT_EDITABLE');
  });

  it('applies the recruiter candidate file row by row and leaves untouched rows alone', async () => {
    const lockedId = await createVerifiedPartner(app, admin, SECOND_PHONE, '+65 9123 4568', 1);
    const othersId = await createVerifiedPartner(app, admin, THIRD_PHONE, '+65 9123 4569', 2);

    await lock(alex.cookie);
    await place();
    await lock(alex.cookie, lockedId);
    await lock(jamie.cookie, othersId);

    const first = await upload([
      [partnerId, dayFirst(daysFromNow(3)), 'Tampines, East'],
      [lockedId, '', 'Bedok'],
      [othersId, '', 'Woodlands'],
      [partnerId, daysFromNow(5), ''],
      ['not-a-candidate', '', 'Bedok'],
    ]);
    expect(first.statusCode).toBe(200);
    expect(first.json().counts).toEqual({ rows: 5, updated: 2, unchanged: 0, errors: 3 });
    expect(first.json().rows.map((row: { outcome: string }) => row.outcome)).toEqual([
      'updated',
      'updated',
      'not_your_candidate',
      'duplicate_in_file',
      'invalid_candidate_id',
    ]);
    expect(first.json().rows[0]).toMatchObject({ previousOrientationDate: daysFromNow(1), newOrientationDate: daysFromNow(3) });
    expect((await myLock()).lock.startDate).toBe(daysFromNow(3));
    expect((await myLock()).partner.hubName).toBe('Tampines, East');
    expect((await myLock(lockedId)).partner.hubName).toBe('Bedok');

    await execute(pool, 'UPDATE recruiter_locks SET start_date = ? WHERE partner_id = ?', ['2020-01-01', partnerId]);

    const second = await upload([
      [partnerId, '2020-01-01', 'Tampines, East'],
      [lockedId, daysFromNow(2), 'Bedok'],
    ]);
    expect(second.json().rows.map((row: { outcome: string }) => row.outcome)).toEqual(['unchanged', 'not_placed']);

    const third = await upload([
      [partnerId, '31/02/2030', ''],
      [lockedId, '', 'x'.repeat(121)],
    ]);
    expect(third.json().rows.map((row: { outcome: string }) => row.outcome)).toEqual(['invalid_date', 'hub_too_long']);

    const fourth = await upload([[partnerId, '2020-01-02', '']]);
    expect(fourth.json().rows[0].outcome).toBe('date_in_past');

    await api(app, { method: 'POST', url: `/api/admin/partners/${partnerId}/mark-joined`, cookie: admin });

    const afterJoining = await upload([[partnerId, daysFromNow(6), 'Tampines, East']]);
    expect(afterJoining.json().rows[0].outcome).toBe('already_joined');

    const tooMany = await api(app, { method: 'POST', url: '/api/recruiter/candidate-updates', cookie: alex.cookie, payload: { fileName: 'x.csv', rows: [] } });
    expect(tooMany.json().error.code).toBe('VALIDATION_FAILED');
  });
});
