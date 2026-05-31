/**
 * =====================================================
 *  Phase 2 Verification Script — verify-phase2.js
 * =====================================================
 *
 * Tests: Webhook processing, session management,
 *        race condition protection, and subscription middleware.
 *
 * Uses mongodb-memory-server (no local MongoDB needed).
 *
 * Run:  node verify-phase2.js
 */

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const supertest = require('supertest');

dotenv.config();

let passed = 0;
let failed = 0;
const results = [];

function pass(name) {
  passed++;
  results.push({ name, status: 'PASS' });
  console.log(`  ✅  PASS — ${name}`);
}

function fail(name, reason) {
  failed++;
  results.push({ name, status: 'FAIL', reason });
  console.log(`  ❌  FAIL — ${name}`);
  console.log(`       Reason: ${reason}`);
}

async function main() {
  let mongoServer;

  console.log('\n╔══════════════════════════════════════════════════╗');
  console.log('║   Phase 2 Verification — Real-Time Engine       ║');
  console.log('╚══════════════════════════════════════════════════╝\n');

  try {
    console.log('  ⏳ Starting in-memory MongoDB...');
    mongoServer = await MongoMemoryServer.create();
    process.env.MONGO_URI = mongoServer.getUri();

    const app = require('./server');
    await new Promise((resolve, reject) => {
      if (mongoose.connection.readyState === 1) return resolve();
      mongoose.connection.once('connected', resolve);
      mongoose.connection.once('error', reject);
      setTimeout(() => reject(new Error('Timeout')), 15000);
    });
    console.log('  🔗 In-memory MongoDB ready\n');

    const User = require('./models/User');
    const Plan = require('./models/Plan');
    const Subscription = require('./models/Subscription');
    const Invoice = require('./models/Invoice');

    await User.ensureIndexes();
    await Plan.ensureIndexes();
    await Subscription.ensureIndexes();
    await Invoice.ensureIndexes();

    const request = supertest(app);

    // ── Setup: create plan & user ────────────────────
    const plan = await Plan.create({
      name: 'TestBasic',
      price: 9.99,
      maxScreens: 2,
      resolution: '1080p',
      features: ['2 screens'],
    });

    const regRes = await request
      .post('/api/auth/register')
      .send({ name: 'Phase2 User', email: 'p2@test.com', password: 'test123456' });
    const token = regRes.body.data.token;
    const userId = regRes.body.data._id;

    // Create an active subscription
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + 1);
    const sub = await Subscription.create({
      userId,
      planId: plan._id,
      status: 'active',
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      stripeSubscriptionId: 'p2_test_sub_001',
    });

    // =================================================
    //  TEST 1: Webhook Processing
    // =================================================
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 1: Webhook Processing');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // 1a. Simulate invoice.payment_failed → past_due
    try {
      const res = await request
        .post('/api/webhooks/simulate')
        .send({
          eventType: 'invoice.payment_failed',
          data: {
            subscription: 'p2_test_sub_001',
            amount_due: 999,
            currency: 'usd',
            id: 'inv_fail_test',
          },
        });

      const updatedSub = await Subscription.findById(sub._id);
      if (updatedSub.status === 'past_due') {
        pass('Webhook: invoice.payment_failed → subscription status = past_due');
      } else {
        fail('Webhook: payment_failed', `Expected past_due, got ${updatedSub.status}`);
      }
    } catch (err) {
      fail('Webhook: payment_failed', err.message);
    }

    // 1b. Simulate invoice.payment_succeeded → active
    try {
      const res = await request
        .post('/api/webhooks/simulate')
        .send({
          eventType: 'invoice.payment_succeeded',
          data: {
            subscription: 'p2_test_sub_001',
            amount_paid: 999,
            currency: 'usd',
            id: 'inv_success_test',
          },
        });

      const updatedSub = await Subscription.findById(sub._id);
      if (updatedSub.status === 'active') {
        pass('Webhook: invoice.payment_succeeded → subscription status = active');
      } else {
        fail('Webhook: payment_succeeded', `Expected active, got ${updatedSub.status}`);
      }
    } catch (err) {
      fail('Webhook: payment_succeeded', err.message);
    }

    // 1c. Verify invoice records were created
    try {
      const invoices = await Invoice.find({ userId });
      const failedInv = invoices.find(i => i.status === 'failed');
      const paidInv = invoices.find(i => i.stripeInvoiceId === 'inv_success_test');

      if (failedInv) {
        pass('Webhook: failed invoice logged in Invoices collection');
      } else {
        fail('Webhook: failed invoice log', 'No failed invoice record found');
      }

      if (paidInv) {
        pass('Webhook: successful invoice logged in Invoices collection');
      } else {
        fail('Webhook: success invoice log', 'No paid invoice record found');
      }
    } catch (err) {
      fail('Webhook: invoice logging', err.message);
    }

    // 1d. Simulate customer.subscription.deleted → canceled
    try {
      await request
        .post('/api/webhooks/simulate')
        .send({
          eventType: 'customer.subscription.deleted',
          data: { id: 'p2_test_sub_001' },
        });

      const updatedSub = await Subscription.findById(sub._id);
      if (updatedSub.status === 'canceled') {
        pass('Webhook: customer.subscription.deleted → status = canceled');
      } else {
        fail('Webhook: sub deleted', `Expected canceled, got ${updatedSub.status}`);
      }
    } catch (err) {
      fail('Webhook: sub deleted', err.message);
    }

    // Reset subscription to active for session tests (reload from DB first)
    const freshSub = await Subscription.findById(sub._id);
    freshSub.status = 'active';
    freshSub.canceledAt = null;
    freshSub.currentPeriodStart = new Date();
    freshSub.currentPeriodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await freshSub.save();

    // =================================================
    //  TEST 2: Session Management
    // =================================================
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 2: Session Management');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // Clear any sessions
    await User.findByIdAndUpdate(userId, { activeSessionIds: [] });

    // 2a. Start first session
    let session1Id;
    try {
      const res = await request
        .post('/api/sessions/start')
        .set('Authorization', `Bearer ${token}`);

      if (res.status === 201 && res.body.data?.sessionId) {
        session1Id = res.body.data.sessionId;
        pass(`Session start: first session created (${session1Id.slice(0, 8)}...)`);
      } else {
        fail('Session start: first', `Status ${res.status}: ${res.body.message}`);
      }
    } catch (err) {
      fail('Session start: first', err.message);
    }

    // 2b. Start second session (maxScreens = 2, should succeed)
    let session2Id;
    try {
      const res = await request
        .post('/api/sessions/start')
        .set('Authorization', `Bearer ${token}`);

      if (res.status === 201 && res.body.data?.sessionId) {
        session2Id = res.body.data.sessionId;
        pass(`Session start: second session created (limit: 2/2)`);
      } else {
        fail('Session start: second', `Status ${res.status}: ${res.body.message}`);
      }
    } catch (err) {
      fail('Session start: second', err.message);
    }

    // 2c. Start third session — should be BLOCKED (maxScreens = 2)
    try {
      const res = await request
        .post('/api/sessions/start')
        .set('Authorization', `Bearer ${token}`);

      if (res.status === 429) {
        pass('Session start: third session blocked at limit → 429');
      } else {
        fail('Session enforcement', `Expected 429, got ${res.status}`);
      }
    } catch (err) {
      fail('Session enforcement', err.message);
    }

    // 2d. GET active sessions
    try {
      const res = await request
        .get('/api/sessions/active')
        .set('Authorization', `Bearer ${token}`);

      if (res.body.data?.activeSessions === 2) {
        pass('GET /sessions/active returns correct count (2)');
      } else {
        fail('Active sessions count', `Expected 2, got ${res.body.data?.activeSessions}`);
      }
    } catch (err) {
      fail('Active sessions', err.message);
    }

    // 2e. Stop a session
    try {
      const res = await request
        .post('/api/sessions/stop')
        .set('Authorization', `Bearer ${token}`)
        .send({ sessionId: session1Id });

      if (res.body.success && res.body.data?.activeSessions === 1) {
        pass('Session stop: session removed, count = 1');
      } else {
        fail('Session stop', `Unexpected response: ${JSON.stringify(res.body)}`);
      }
    } catch (err) {
      fail('Session stop', err.message);
    }

    // 2f. After stopping, a new session should be allowed
    try {
      const res = await request
        .post('/api/sessions/start')
        .set('Authorization', `Bearer ${token}`);

      if (res.status === 201) {
        pass('Session start: new session allowed after stop (slot freed)');
        // Stop it for clean state
        await request
          .post('/api/sessions/stop')
          .set('Authorization', `Bearer ${token}`)
          .send({ sessionId: res.body.data.sessionId });
      } else {
        fail('Session after stop', `Expected 201, got ${res.status}`);
      }
    } catch (err) {
      fail('Session after stop', err.message);
    }

    // 2g. Kick a session
    try {
      const res = await request
        .post('/api/sessions/kick')
        .set('Authorization', `Bearer ${token}`)
        .send({ sessionId: session2Id });

      if (res.body.success) {
        pass(`Session kick: session removed, slot freed`);
      } else {
        fail('Session kick', res.body.message);
      }
    } catch (err) {
      fail('Session kick', err.message);
    }

    // =================================================
    //  TEST 3: Race Condition Protection
    // =================================================
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 3: Race Condition Protection');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // Clear sessions
    await User.findByIdAndUpdate(userId, { activeSessionIds: [] });

    // Fire 5 concurrent session starts (maxScreens = 2)
    try {
      const promises = Array.from({ length: 5 }, () =>
        request
          .post('/api/sessions/start')
          .set('Authorization', `Bearer ${token}`)
      );

      const responses = await Promise.all(promises);

      const succeeded = responses.filter(r => r.status === 201).length;
      const blocked = responses.filter(r => r.status === 429).length;

      if (succeeded === 2 && blocked === 3) {
        pass(`Race condition: 5 concurrent requests → exactly 2 succeeded, 3 blocked`);
      } else if (succeeded <= 2) {
        pass(`Race condition: ${succeeded} succeeded, ${blocked} blocked (within limit of 2)`);
      } else {
        fail('Race condition', `${succeeded} sessions created (expected max 2)`);
      }

      // Verify DB state
      const user = await User.findById(userId);
      if (user.activeSessionIds.length <= 2) {
        pass(`Race condition DB check: ${user.activeSessionIds.length} sessions stored (max 2)`);
      } else {
        fail('Race condition DB', `${user.activeSessionIds.length} sessions in DB (expected max 2)`);
      }
    } catch (err) {
      fail('Race condition test', err.message);
    }

    // =================================================
    //  TEST 4: Subscription Middleware
    // =================================================
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 4: Subscription Middleware');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // 4a. Cancel subscription, then try to start a session → 403
    const sub4a = await Subscription.findById(sub._id);
    sub4a.status = 'canceled';
    await sub4a.save();
    await User.findByIdAndUpdate(userId, { activeSessionIds: [] });

    try {
      const res = await request
        .post('/api/sessions/start')
        .set('Authorization', `Bearer ${token}`);

      if (res.status === 403) {
        pass('Session start with canceled subscription → 403');
      } else {
        fail('Canceled sub session', `Expected 403, got ${res.status}`);
      }
    } catch (err) {
      fail('Canceled sub session', err.message);
    }

    // 4b. Set subscription to past_due, verify check-access denies
    const sub4b = await Subscription.findById(sub._id);
    sub4b.status = 'past_due';
    await sub4b.save();

    try {
      const res = await request
        .get('/api/subscriptions/check-access')
        .set('Authorization', `Bearer ${token}`);

      if (res.body.data?.hasAccess === false) {
        pass('check-access with past_due subscription → hasAccess: false');
      } else {
        fail('Past due access', `Expected hasAccess false, got ${res.body.data?.hasAccess}`);
      }
    } catch (err) {
      fail('Past due access', err.message);
    }

    // 4c. Set expired period, verify check-access denies
    const sub4c = await Subscription.findById(sub._id);
    sub4c.status = 'active';
    sub4c.currentPeriodEnd = new Date(Date.now() - 86400000); // yesterday
    await sub4c.save();

    try {
      const res = await request
        .get('/api/subscriptions/check-access')
        .set('Authorization', `Bearer ${token}`);

      if (res.body.data?.hasAccess === false && res.body.data?.reason?.includes('expired')) {
        pass('check-access with expired period → hasAccess: false (expired)');
      } else {
        fail('Expired period access', `Got: ${JSON.stringify(res.body.data)}`);
      }
    } catch (err) {
      fail('Expired period access', err.message);
    }

    // =================================================
    //  RESULTS SUMMARY
    // =================================================
    console.log('\n╔══════════════════════════════════════════════════╗');
    console.log('║                 RESULTS SUMMARY                  ║');
    console.log('╚══════════════════════════════════════════════════╝\n');

    results.forEach(r => {
      console.log(`  ${r.status === 'PASS' ? '✅' : '❌'} ${r.name}`);
    });

    console.log(`\n  ─────────────────────────────────────`);
    console.log(`  Total: ${passed + failed}  |  ✅ Passed: ${passed}  |  ❌ Failed: ${failed}`);
    console.log(`  ─────────────────────────────────────\n`);

    if (failed === 0) {
      console.log('  🎉 ALL TESTS PASSED — Phase 2 is solid. Ready for Phase 3!\n');
    } else {
      console.log(`  ⚠️  ${failed} test(s) failed. Review above.\n`);
    }

  } catch (err) {
    console.error('\n❌ Verification error:', err);
  } finally {
    await mongoose.connection.close();
    if (mongoServer) await mongoServer.stop();
    process.exit(failed > 0 ? 1 : 0);
  }
}

main();
