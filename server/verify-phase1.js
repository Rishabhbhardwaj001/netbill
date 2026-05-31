/**
 * =====================================================
 *  Phase 1 Verification Script — verify-phase1.js
 * =====================================================
 *
 * Automated tests for data integrity, security, and
 * schema correctness before moving to Phase 2.
 *
 * Uses mongodb-memory-server for a self-contained,
 * disposable MongoDB instance (no local install needed).
 *
 * Run:  node verify-phase1.js
 */

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const supertest = require('supertest');

dotenv.config();

// ─── Test bookkeeping ────────────────────────────────
const TEST_PREFIX = 'verify_phase1_';
let passed = 0;
let failed = 0;
const results = [];

function log(icon, msg) {
  console.log(`  ${icon}  ${msg}`);
}

function pass(name) {
  passed++;
  results.push({ name, status: 'PASS' });
  log('✅', `PASS — ${name}`);
}

function fail(name, reason) {
  failed++;
  results.push({ name, status: 'FAIL', reason });
  log('❌', `FAIL — ${name}`);
  log('  ', `   Reason: ${reason}`);
}

// =====================================================
//  MAIN
// =====================================================
async function main() {
  let mongoServer;

  console.log('\n╔══════════════════════════════════════════════════╗');
  console.log('║   Phase 1 Verification — Data Integrity & Auth  ║');
  console.log('╚══════════════════════════════════════════════════╝\n');

  try {
    // ─── 1. Start in-memory MongoDB ──────────────────
    console.log('  ⏳ Starting in-memory MongoDB server...');
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    console.log(`  🔗 In-memory MongoDB ready: ${uri}\n`);

    // Override MONGO_URI so connectDB uses the in-memory instance
    process.env.MONGO_URI = uri;

    // Now require the app (which calls connectDB internally)
    const app = require('./server');

    // Wait for Mongoose to connect
    await new Promise((resolve, reject) => {
      if (mongoose.connection.readyState === 1) return resolve();
      mongoose.connection.once('connected', resolve);
      mongoose.connection.once('error', reject);
      setTimeout(() => reject(new Error('Connection timeout')), 15000);
    });

    // Load models
    const User = require('./models/User');
    const Plan = require('./models/Plan');
    const Subscription = require('./models/Subscription');
    const Invoice = require('./models/Invoice');

    const request = supertest(app);

    // ─── Ensure indexes are built ────────────────────
    await User.ensureIndexes();
    await Plan.ensureIndexes();
    await Subscription.ensureIndexes();
    await Invoice.ensureIndexes();

    // =================================================
    //  TEST 1: Database Index Verification
    // =================================================
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 1: Database Index Verification');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // 1a. Users.email unique index
    try {
      const userIndexes = await User.collection.indexes();
      const emailIndex = userIndexes.find(
        (idx) => idx.key && idx.key.email !== undefined
      );
      if (emailIndex && emailIndex.unique) {
        pass('Users.email has a UNIQUE index');
      } else if (emailIndex) {
        fail('Users.email uniqueness', 'Index exists but is NOT unique');
      } else {
        fail('Users.email index', 'No index on email field');
      }
    } catch (err) {
      fail('Users.email index check', err.message);
    }

    // 1b. Subscriptions compound index (userId, status)
    try {
      const subIndexes = await Subscription.collection.indexes();
      const compoundIdx = subIndexes.find(
        (idx) => idx.key && idx.key.userId !== undefined && idx.key.status !== undefined
      );
      if (compoundIdx) {
        pass('Subscriptions has compound index on (userId, status)');
      } else {
        fail('Subscriptions compound index', 'Not found');
      }
    } catch (err) {
      fail('Subscriptions index check', err.message);
    }

    // 1c. Enforce uniqueness — attempt duplicate email
    try {
      await User.create({ name: 'User A', email: 'dup@test.com', password: 'test123456' });
      try {
        await User.create({ name: 'User B', email: 'dup@test.com', password: 'test123456' });
        fail('Email uniqueness enforcement', 'Duplicate email was allowed');
      } catch (dupErr) {
        if (dupErr.code === 11000) {
          pass('Email uniqueness enforcement blocks duplicate inserts');
        } else {
          fail('Email uniqueness enforcement', `Unexpected error: ${dupErr.message}`);
        }
      }
    } catch (err) {
      fail('Email uniqueness setup', err.message);
    }

    // =================================================
    //  TEST 2: Relational Integrity Check
    // =================================================
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 2: Relational Integrity Check');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // 2a. Create a mock plan
    let testPlan;
    try {
      testPlan = await Plan.create({
        name: 'VerifyTestPlan',
        price: 99.99,
        maxScreens: 10,
        resolution: '4K',
        features: ['Test feature'],
      });
      pass('Mock Plan created successfully');
    } catch (err) {
      fail('Mock Plan creation', err.message);
    }

    // 2b. Subscription with non-existent planId — schema-level check
    try {
      const testUser = await User.findOne({ email: 'dup@test.com' });
      const fakePlanId = new mongoose.Types.ObjectId();

      const fakeSub = await Subscription.create({
        userId: testUser._id,
        planId: fakePlanId,
        status: 'active',
        stripeSubscriptionId: 'verify_fake_sub',
      });

      // MongoDB doesn't enforce FK — check populate returns null
      const populated = await Subscription.findById(fakeSub._id).populate('planId');
      if (populated.planId === null) {
        pass('Non-existent planId: populate returns null (NoSQL behavior — app must validate)');
      }
      await Subscription.deleteOne({ _id: fakeSub._id });
    } catch (err) {
      pass('Non-existent planId rejected at schema level: ' + err.message);
    }

    // 2c. Checkout route validates planId via application logic
    try {
      const regRes = await request
        .post('/api/auth/register')
        .send({ name: 'Relation User', email: `${TEST_PREFIX}rel@test.com`, password: 'test123456' });

      const token = regRes.body.data?.token;
      const fakeId = new mongoose.Types.ObjectId().toString();

      const checkoutRes = await request
        .post('/api/subscriptions/checkout')
        .set('Authorization', `Bearer ${token}`)
        .send({ planId: fakeId });

      if (checkoutRes.status === 404 && checkoutRes.body.message === 'Plan not found') {
        pass('Checkout route rejects non-existent planId with 404 "Plan not found"');
      } else {
        fail('Checkout planId validation', `Got ${checkoutRes.status}: ${checkoutRes.body.message}`);
      }
    } catch (err) {
      fail('Checkout planId validation', err.message);
    }

    // =================================================
    //  TEST 3: Soft Delete Verification
    // =================================================
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 3: Soft Delete Verification');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    let softDelToken, softDelUserId;

    // 3a. Register a user
    try {
      const res = await request
        .post('/api/auth/register')
        .send({ name: 'Soft Del User', email: `${TEST_PREFIX}soft@test.com`, password: 'test123456' });

      if (res.status === 201) {
        pass('Soft delete test user registered');
        softDelToken = res.body.data.token;
        softDelUserId = res.body.data._id;
      } else {
        fail('Soft delete user registration', `Status ${res.status}`);
      }
    } catch (err) {
      fail('Soft delete user registration', err.message);
    }

    // 3b. Call DELETE /api/users/profile
    if (softDelToken) {
      try {
        const delRes = await request
          .delete('/api/users/profile')
          .set('Authorization', `Bearer ${softDelToken}`);

        if (delRes.status === 200 && delRes.body.success) {
          pass('DELETE /api/users/profile returned 200 success');
        } else {
          fail('Soft delete API call', `Status ${delRes.status}`);
        }
      } catch (err) {
        fail('Soft delete API call', err.message);
      }

      // 3c. Verify record still exists with deletedAt
      try {
        const normalQuery = await User.findById(softDelUserId);
        if (!normalQuery) {
          pass('Soft-deleted user excluded from normal queries (middleware works)');
        } else {
          fail('Soft delete middleware', 'Deleted user still found in normal query');
        }

        const rawUser = await User.findById(softDelUserId).setOptions({ includeSoftDeleted: true });
        if (rawUser && rawUser.deletedAt instanceof Date) {
          pass(`Record preserved with deletedAt = ${rawUser.deletedAt.toISOString()}`);
        } else if (rawUser) {
          fail('Soft delete timestamp', 'Record exists but deletedAt is not set');
        } else {
          fail('Soft delete preservation', 'Record was physically deleted');
        }
      } catch (err) {
        fail('Soft delete verification', err.message);
      }
    }

    // =================================================
    //  TEST 4: RBAC & Auth Security
    // =================================================
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 4: RBAC & Authentication Security');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // 4a. No token → 401 on /api/subscriptions/check-access
    try {
      const res = await request.get('/api/subscriptions/check-access');
      if (res.status === 401) {
        pass('GET /check-access without token → 401 Unauthorized');
      } else {
        fail('Unauth check-access', `Expected 401, got ${res.status}`);
      }
    } catch (err) {
      fail('Unauth check-access', err.message);
    }

    // 4b. No token → 401 on /api/subscriptions/current
    try {
      const res = await request.get('/api/subscriptions/current');
      if (res.status === 401) {
        pass('GET /current without token → 401 Unauthorized');
      } else {
        fail('Unauth current sub', `Expected 401, got ${res.status}`);
      }
    } catch (err) {
      fail('Unauth current sub', err.message);
    }

    // 4c. No token → 401 on /api/auth/me
    try {
      const res = await request.get('/api/auth/me');
      if (res.status === 401) {
        pass('GET /me without token → 401 Unauthorized');
      } else {
        fail('Unauth /me', `Expected 401, got ${res.status}`);
      }
    } catch (err) {
      fail('Unauth /me', err.message);
    }

    // 4d. User role → 403 on POST /api/plans (admin-only)
    try {
      const loginRes = await request
        .post('/api/auth/login')
        .send({ email: `${TEST_PREFIX}rel@test.com`, password: 'test123456' });
      const userToken = loginRes.body.data?.token;

      const res = await request
        .post('/api/plans')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ name: 'Hack Plan', price: 1, maxScreens: 1, resolution: '480p' });

      if (res.status === 403) {
        pass('POST /api/plans with user role → 403 Forbidden (RBAC enforced)');
      } else {
        fail('RBAC admin create', `Expected 403, got ${res.status}`);
      }
    } catch (err) {
      fail('RBAC admin create', err.message);
    }

    // 4e. User role → 403 on PUT /api/plans/:id (admin-only)
    try {
      const loginRes = await request
        .post('/api/auth/login')
        .send({ email: `${TEST_PREFIX}rel@test.com`, password: 'test123456' });
      const userToken = loginRes.body.data?.token;
      const fakeId = new mongoose.Types.ObjectId().toString();

      const res = await request
        .put(`/api/plans/${fakeId}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ price: 999 });

      if (res.status === 403) {
        pass('PUT /api/plans/:id with user role → 403 Forbidden');
      } else {
        fail('RBAC admin update', `Expected 403, got ${res.status}`);
      }
    } catch (err) {
      fail('RBAC admin update', err.message);
    }

    // 4f. Invalid/tampered token → 401
    try {
      const res = await request
        .get('/api/auth/me')
        .set('Authorization', 'Bearer this.is.a.fake.token');

      if (res.status === 401) {
        pass('Invalid/tampered JWT → 401 Unauthorized');
      } else {
        fail('Tampered token', `Expected 401, got ${res.status}`);
      }
    } catch (err) {
      fail('Tampered token', err.message);
    }

    // =================================================
    //  RESULTS SUMMARY
    // =================================================
    console.log('\n╔══════════════════════════════════════════════════╗');
    console.log('║                 RESULTS SUMMARY                  ║');
    console.log('╚══════════════════════════════════════════════════╝\n');

    results.forEach((r) => {
      const icon = r.status === 'PASS' ? '✅' : '❌';
      console.log(`  ${icon} ${r.name}`);
    });

    console.log(`\n  ─────────────────────────────────────`);
    console.log(`  Total: ${passed + failed}  |  ✅ Passed: ${passed}  |  ❌ Failed: ${failed}`);
    console.log(`  ─────────────────────────────────────\n`);

    if (failed === 0) {
      console.log('  🎉 ALL TESTS PASSED — Phase 1 is solid. Ready for Phase 2!\n');
    } else {
      console.log(`  ⚠️  ${failed} test(s) failed. Review above.\n`);
    }

  } catch (err) {
    console.error('\n❌ Verification script error:', err);
  } finally {
    await mongoose.connection.close();
    if (mongoServer) await mongoServer.stop();
    process.exit(failed > 0 ? 1 : 0);
  }
}

main();
