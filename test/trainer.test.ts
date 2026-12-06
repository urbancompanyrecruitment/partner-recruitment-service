import type { App } from '../src/buildApp.js';
import { execute, pool, query } from '../src/common/db/index.js';
import {
  api,
  closeDatabase,
  COOKIE,
  cookieOf,
  createAdminAccount,
  createApp,
  createRecruiterAccount,
  createTrainerAccount,
  importVerification,
  partnerDetails,
  prepareDatabase,
  resetDatabase,
  signUp,
} from './helpers.js';

const SINGAPORE_PHONE = '+95 9876 1001';

const MYANMAR_PHONE = '+95 9876 1002';

const record = (app: App, cookie: Record<string, string>, partnerId: string, stage: string, result: string, comments?: string) =>
  api(app, { method: 'POST', url: `/api/trainer/candidates/${partnerId}/assessments`, cookie, payload: { stage, result, comments } });

const verify = (app: App, cookie: Record<string, string>, partnerId: string) =>
  api(app, { method: 'POST', url: `/api/trainer/candidates/${partnerId}/verify`, cookie });

describe('trainer flow', () => {
  let app: App;
  let admin: Record<string, string>;
  let tina: { id: string; cookie: Record<string, string>; temporaryPassword: string };
  let singaporeId: string;
  let myanmarId: string;

  const assign = (partnerId: string, trainerId: string | null) =>
    api(app, { method: 'PUT', url: `/api/admin/partners/${partnerId}/trainer`, cookie: admin, payload: { trainerId } });

  beforeAll(async () => {
    await prepareDatabase();

    app = await createApp();
  });

  beforeEach(async () => {
    await resetDatabase();

    admin = (await createAdminAccount(app)).cookie;
    tina = await createTrainerAccount(app, admin);
    singaporeId = (await signUp(app, { primaryPhone: SINGAPORE_PHONE })).json().partner.id;
    myanmarId = (await signUp(app, { primaryPhone: MYANMAR_PHONE, country: 'Myanmar', city: 'Mandalay', interviewCity: 'yangon' })).json().partner.id;
  });

  afterAll(async () => {
    await app.close();

    await closeDatabase();
  });

  it('lets an admin create, suspend and reactivate a trainer, and a suspended trainer is signed out', async () => {
    const list = await api(app, { method: 'GET', url: '/api/admin/trainers', cookie: admin });

    expect(list.json()).toMatchObject([{ id: tina.id, country: 'Singapore', active: true }]);

    const me = await api(app, { method: 'GET', url: '/api/trainer/auth/me', cookie: tina.cookie });

    expect(me.json()).toMatchObject({ id: tina.id, country: 'Singapore' });

    const suspended = await api(app, { method: 'PUT', url: `/api/admin/trainers/${tina.id}/status`, cookie: admin, payload: { status: 'suspended' } });

    expect(suspended.json().active).toBe(false);

    const afterSuspension = await api(app, { method: 'GET', url: '/api/trainer/candidates', cookie: tina.cookie });

    expect(afterSuspension.statusCode).toBe(401);

    const login = await api(app, { method: 'POST', url: '/api/trainer/auth/login', payload: { email: 'tina@uc.sg', password: tina.temporaryPassword } });

    expect(login.json().error.code).toBe('TRAINER_SUSPENDED');

    await api(app, { method: 'PUT', url: `/api/admin/trainers/${tina.id}/status`, cookie: admin, payload: { status: 'active' } });

    const again = await api(app, { method: 'POST', url: '/api/trainer/auth/login', payload: { email: 'tina@uc.sg', password: tina.temporaryPassword } });

    expect(again.statusCode).toBe(200);
  });

  it('voids the old session when an admin resets the trainer password', async () => {
    const reset = await api(app, { method: 'POST', url: `/api/admin/trainers/${tina.id}/reset-password`, cookie: admin });

    expect((await api(app, { method: 'GET', url: '/api/trainer/auth/me', cookie: tina.cookie })).statusCode).toBe(401);

    const login = await api(app, {
      method: 'POST',
      url: '/api/trainer/auth/login',
      payload: { email: 'tina@uc.sg', password: reset.json().temporaryPassword },
    });

    expect(login.statusCode).toBe(200);

    const changed = await api(app, {
      method: 'POST',
      url: '/api/trainer/change-password',
      cookie: { [COOKIE.trainer]: cookieOf(login, COOKIE.trainer) },
      payload: { currentPassword: reset.json().temporaryPassword, newPassword: 'a-new-password' },
    });

    expect(changed.statusCode).toBe(204);
  });

  it('shows a trainer only the candidates of their own area', async () => {
    const list = await api(app, { method: 'GET', url: '/api/trainer/candidates', cookie: tina.cookie });

    expect(list.json().map((candidate: { id: string }) => candidate.id)).toEqual([singaporeId]);

    expect(list.json()[0]).toMatchObject({ progress: 'awaiting_l1', assessments: [] });

    expect(list.json()[0].primaryPhone).toBeUndefined();

    const other = await api(app, { method: 'GET', url: `/api/trainer/candidates/${myanmarId}`, cookie: tina.cookie });

    expect(other.statusCode).toBe(404);

    const note = await api(app, { method: 'POST', url: `/api/trainer/candidates/${myanmarId}/notes`, cookie: tina.cookie, payload: { body: 'hi' } });

    expect(note.statusCode).toBe(404);

    const csv = await api(app, { method: 'GET', url: '/api/trainer/candidates.csv', cookie: tina.cookie });

    expect(csv.body).toContain(singaporeId);

    expect(csv.body).not.toContain(myanmarId);

    const profile = await api(app, { method: 'GET', url: `/api/trainer/candidates/${singaporeId}`, cookie: tina.cookie });

    expect(profile.json()).toMatchObject({ id: singaporeId, primaryPhone: '+9598761001', notes: [] });

    const audits = await query(pool, "SELECT actor_type, actor_id FROM audit_logs WHERE action = 'phone.revealed' AND entity_id = ?", [singaporeId]);

    expect(audits).toEqual([{ actor_type: 'trainer', actor_id: tina.id }]);
  });

  it('assigns a trainer only from the candidate area, only while active and only before a decision', async () => {
    const yangonTrainer = await createTrainerAccount(app, admin, 'ko@uc.mm', 'Myanmar');

    expect((await assign(singaporeId, yangonTrainer.id)).json().error.code).toBe('TRAINER_AREA_MISMATCH');

    const assigned = await assign(singaporeId, tina.id);

    expect(assigned.json()).toMatchObject({ assignedTrainer: { id: tina.id } });

    const filtered = await api(app, { method: 'GET', url: `/api/trainer/candidates?trainerId=${tina.id}`, cookie: tina.cookie });

    expect(filtered.json()).toHaveLength(1);

    expect((await assign(singaporeId, null)).json().assignedTrainer).toBeUndefined();

    await api(app, { method: 'PUT', url: `/api/admin/trainers/${tina.id}/status`, cookie: admin, payload: { status: 'suspended' } });

    expect((await assign(singaporeId, tina.id)).json().error.code).toBe('TRAINER_NOT_ACTIVE');

    await importVerification(app, admin, [[MYANMAR_PHONE, 'true']]);

    expect((await assign(myanmarId, yangonTrainer.id)).json().error.code).toBe('INVALID_TRANSITION');
  });

  it('lets only the assigned trainer record stages, in order and once each', async () => {
    const other = await createTrainerAccount(app, admin, 'sam@uc.sg');

    expect((await record(app, tina.cookie, singaporeId, 'l1', 'passed')).json().error.code).toBe('NOT_ASSIGNED_TRAINER');

    await assign(singaporeId, tina.id);

    expect((await record(app, other.cookie, singaporeId, 'l1', 'passed')).json().error.code).toBe('NOT_ASSIGNED_TRAINER');

    expect((await record(app, tina.cookie, singaporeId, 'l2', 'passed')).json().error.code).toBe('ASSESSMENT_OUT_OF_ORDER');

    const l1 = await record(app, tina.cookie, singaporeId, 'l1', 'passed', '  Clear spoken English  ');

    expect(l1.json()).toMatchObject({
      progress: 'awaiting_l2',
      assessments: [{ stage: 'l1', result: 'passed', comments: 'Clear spoken English', trainer: { id: tina.id } }],
    });

    expect((await record(app, tina.cookie, singaporeId, 'l1', 'failed')).json().error.code).toBe('ASSESSMENT_ALREADY_RECORDED');

    expect((await verify(app, tina.cookie, singaporeId)).json().error.code).toBe('ASSESSMENTS_INCOMPLETE');

    const notes = await api(app, { method: 'POST', url: `/api/trainer/candidates/${singaporeId}/notes`, cookie: other.cookie, payload: { body: 'Late by 10 min' } });

    expect(notes.json()).toMatchObject([{ body: 'Late by 10 min', trainer: { id: other.id } }]);
  });

  it('ends the application when a stage fails, and the CSV then reports it as already failed', async () => {
    await assign(singaporeId, tina.id);

    await record(app, tina.cookie, singaporeId, 'l1', 'passed');

    const failed = await record(app, tina.cookie, singaporeId, 'l2', 'failed', 'Missed corners');

    expect(failed.json()).toMatchObject({ state: 'verification_failed', progress: 'failed' });
    expect(failed.json().verifiedByTrainer).toBeUndefined();
    expect(failed.json().primaryPhone).toBeUndefined();

    expect((await record(app, tina.cookie, singaporeId, 'l3', 'passed')).json().error.code).toBe('INVALID_TRANSITION');

    const [partner] = await query(pool, 'SELECT verified_at, verified_by_trainer_id, verified_by_admin_id FROM partners WHERE id = ?', [singaporeId]);

    expect(partner).toEqual({ verified_at: null, verified_by_trainer_id: tina.id, verified_by_admin_id: null });

    const history = await query(pool, 'SELECT actor_type, reason FROM partner_state_history WHERE partner_id = ?', [singaporeId]);

    expect(history).toEqual([{ actor_type: 'trainer', reason: 'assessment_failed' }]);

    const imported = await importVerification(app, admin, [[SINGAPORE_PHONE, 'true']]);

    expect(imported.json().rows[0].outcome).toBe('already_failed');
  });

  it('confirms UC Verified after all three stages pass, with the same effects as the verified CSV', async () => {
    const recruiter = await createRecruiterAccount(app, admin);
    const registered = await api(app, {
      method: 'POST',
      url: '/api/recruiter/partners',
      cookie: recruiter.cookie,
      payload: await partnerDetails({ primaryPhone: '+95 9876 1003', firstName: 'Khin', lastName: 'Myo' }),
    });
    const partnerId = registered.json().partner.id;

    await assign(partnerId, tina.id);

    await record(app, tina.cookie, partnerId, 'l1', 'passed');

    await record(app, tina.cookie, partnerId, 'l2', 'passed');

    expect((await record(app, tina.cookie, partnerId, 'l3', 'passed')).json().progress).toBe('awaiting_verification');

    const verified = await verify(app, tina.cookie, partnerId);

    expect(verified.json()).toMatchObject({ state: 'verified', progress: 'verified', verifiedByTrainer: { id: tina.id }, verifiedByUpload: false });

    const notifications = await query(pool, 'SELECT type FROM partner_notifications WHERE partner_id = ?', [partnerId]);

    expect(notifications).toEqual([{ type: 'verified' }]);

    const locks = await query(pool, 'SELECT locked_by, origin FROM recruiter_locks WHERE partner_id = ?', [partnerId]);

    expect(locks).toEqual([{ locked_by: recruiter.id, origin: 'registration' }]);

    const history = await query(pool, 'SELECT reason FROM partner_state_history WHERE partner_id = ?', [partnerId]);

    expect(history).toEqual([{ reason: 'verified_by_trainer' }]);

    expect((await verify(app, tina.cookie, partnerId)).json().error.code).toBe('INVALID_TRANSITION');

    const imported = await importVerification(app, admin, [['+95 9876 1003', 'false']]);

    expect(imported.json().rows[0].outcome).toBe('already_verified');

    const adminList = await api(app, { method: 'GET', url: '/api/admin/partners', cookie: admin });
    const listed = adminList.json().find((candidate: { id: string }) => candidate.id === partnerId);

    expect(listed).toMatchObject({ progress: 'verified', assignedTrainer: { id: tina.id }, assessments: [{ stage: 'l1' }, { stage: 'l2' }, { stage: 'l3' }] });
  });

  it('rolls back the stage result when the failure decision cannot be written', async () => {
    await assign(singaporeId, tina.id);

    await execute(pool, 'ALTER TABLE partner_state_history DROP CONSTRAINT ck_psh_actor_type');

    await execute(pool, "ALTER TABLE partner_state_history ADD CONSTRAINT ck_psh_actor_type CHECK (actor_type IN ('partner', 'admin', 'recruiter', 'system'))");

    try {
      const response = await record(app, tina.cookie, singaporeId, 'l1', 'failed');

      expect(response.statusCode).toBe(500);
    } finally {
      await execute(pool, 'ALTER TABLE partner_state_history DROP CONSTRAINT ck_psh_actor_type');

      await execute(
        pool,
        "ALTER TABLE partner_state_history ADD CONSTRAINT ck_psh_actor_type CHECK (actor_type IN ('partner', 'admin', 'recruiter', 'trainer', 'system'))",
      );
    }

    expect(await query(pool, 'SELECT id FROM partner_assessments')).toEqual([]);

    expect(await query(pool, 'SELECT state FROM partners WHERE id = ?', [singaporeId])).toEqual([{ state: 'signed_up' }]);
  });
});
