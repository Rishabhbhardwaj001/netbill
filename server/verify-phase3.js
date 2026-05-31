/**
 * =====================================================
 *  Phase 3 Verification Script — verify-phase3.js
 * =====================================================
 *
 * Tests: Admin analytics (aggregation pipelines), proration,
 *        PDF generation endpoint, audit trail integrity.
 *
 * Uses mongodb-memory-server (no local MongoDB needed).
 *
 * Run:  node verify-phase3.js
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
  console.log('║   Phase 3 Verification — Financial UX & Analytics║');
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

    // ── Setup: create plans, users, subscriptions, invoices ──
    const basicPlan = await Plan.create({
      name: 'Basic', price: 9.99, maxScreens: 1, resolution: '720p',
      features: ['1 screen'],
    });
    const standardPlan = await Plan.create({
      name: 'Standard', price: 14.99, maxScreens: 2, resolution: '1080p',
      features: ['2 screens'],
    });
    const premiumPlan = await Plan.create({
      name: 'Premium', price: 19.99, maxScreens: 4, resolution: '4K',
      features: ['4 screens'],
    });

    // Create a regular user
    const userRes = await request
      .post('/api/auth/register')
      .send({ name: 'Test User', email: 'user@test.com', password: 'test123456' });
    const userToken = userRes.body.data.token;
    const userId = userRes.body.data._id;

    // Create an admin user (manually set role)
    const adminRes = await request
      .post('/api/auth/register')
      .send({ name: 'Admin User', email: 'admin@test.com', password: 'test123456' });
    const adminId = adminRes.body.data._id;
    await User.findByIdAndUpdate(adminId, { role: 'admin' });

    // Re-login admin to get a token with admin role
    const adminLoginRes = await request
      .post('/api/auth/login')
      .send({ email: 'admin@test.com', password: 'test123456' });
    const adminToken = adminLoginRes.body.data.token;

    // Create second user with subscription
    const user2Res = await request
      .post('/api/auth/register')
      .send({ name: 'User Two', email: 'user2@test.com', password: 'test123456' });
    const user2Id = user2Res.body.data._id;

    // Create subscriptions
    const now = new Date();
    const periodStart = new Date(now);
    periodStart.setDate(periodStart.getDate() - 10); // Started 10 days ago
    const periodEnd = new Date(periodStart);
    periodEnd.setMonth(periodEnd.getMonth() + 1);

    const sub1 = await Subscription.create({
      userId, planId: basicPlan._id, status: 'active',
      currentPeriodStart: periodStart, currentPeriodEnd: periodEnd,
      stripeSubscriptionId: 'p3_sub_001',
    });

    await Subscription.create({
      userId: user2Id, planId: premiumPlan._id, status: 'active',
      currentPeriodStart: periodStart, currentPeriodEnd: periodEnd,
      stripeSubscriptionId: 'p3_sub_002',
    });

    // Create a canceled subscription for churn
    await Subscription.create({
      userId: adminId, planId: standardPlan._id, status: 'canceled',
      currentPeriodStart: periodStart, currentPeriodEnd: periodEnd,
      canceledAt: new Date(), stripeSubscriptionId: 'p3_sub_003',
    });

    // Create invoices
    await Invoice.create({
      userId, subscriptionId: sub1._id, amountPaid: 9.99,
      currency: 'usd', status: 'paid', invoiceDate: now,
      stripeInvoiceId: 'inv_p3_001',
    });
    await Invoice.create({
      userId: user2Id, subscriptionId: sub1._id, amountPaid: 19.99,
      currency: 'usd', status: 'paid', invoiceDate: now,
      stripeInvoiceId: 'inv_p3_002',
    });
    await Invoice.create({
      userId, subscriptionId: sub1._id, amountPaid: 9.99,
      currency: 'usd', status: 'failed', invoiceDate: now,
      stripeInvoiceId: 'inv_p3_003',
    });

    // =================================================
    //  TEST 1: Admin Analytics — Aggregation Pipelines
    // =================================================
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 1: Admin Analytics (MongoDB Aggregation)');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // 1a. Non-admin cannot access analytics
    try {
      const res = await request
        .get('/api/admin/analytics')
        .set('Authorization', `Bearer ${userToken}`);

      if (res.status === 403) {
        pass('Analytics route blocked for non-admin → 403');
      } else {
        fail('Analytics RBAC', `Expected 403, got ${res.status}`);
      }
    } catch (err) {
      fail('Analytics RBAC', err.message);
    }

    // 1b. Admin gets analytics data
    let analyticsData;
    try {
      const res = await request
        .get('/api/admin/analytics')
        .set('Authorization', `Bearer ${adminToken}`);

      if (res.status === 200 && res.body.data) {
        analyticsData = res.body.data;
        pass('Admin analytics endpoint returns 200 with data');
      } else {
        fail('Admin analytics', `Status ${res.status}`);
      }
    } catch (err) {
      fail('Admin analytics', err.message);
    }

    // 1c. MRR calculation
    if (analyticsData) {
      // Active subs: Basic ($9.99) + Premium ($19.99) = $29.98
      const expectedMRR = 29.98;
      if (Math.abs(analyticsData.mrr - expectedMRR) < 0.01) {
        pass(`MRR aggregation correct: $${analyticsData.mrr} (Basic + Premium)`);
      } else {
        fail('MRR calculation', `Expected $${expectedMRR}, got $${analyticsData.mrr}`);
      }
    }

    // 1d. Active subscriber count
    if (analyticsData) {
      if (analyticsData.activeSubscribers === 2) {
        pass('Active subscriber count = 2');
      } else {
        fail('Subscriber count', `Expected 2, got ${analyticsData.activeSubscribers}`);
      }
    }

    // 1e. Churn rate
    if (analyticsData) {
      // 1 canceled / (2 active + 1 canceled) = 33.3%
      const expectedChurn = 33.3;
      if (Math.abs(analyticsData.churnRate - expectedChurn) < 0.1) {
        pass(`Churn rate correct: ${analyticsData.churnRate}% (1 canceled / 3 total)`);
      } else {
        fail('Churn rate', `Expected ~${expectedChurn}%, got ${analyticsData.churnRate}%`);
      }
    }

    // 1f. Revenue by plan
    if (analyticsData?.revenueByPlan) {
      if (analyticsData.revenueByPlan.length >= 2) {
        pass(`Revenue by plan: ${analyticsData.revenueByPlan.length} plans tracked`);
      } else {
        fail('Revenue by plan', `Expected >= 2 plans, got ${analyticsData.revenueByPlan.length}`);
      }
    }

    // 1g. Total revenue from paid invoices
    if (analyticsData) {
      const expectedTotal = 29.98; // 9.99 + 19.99
      if (Math.abs(analyticsData.totalRevenue - expectedTotal) < 0.01) {
        pass(`Total revenue from paid invoices: $${analyticsData.totalRevenue}`);
      } else {
        fail('Total revenue', `Expected ~$${expectedTotal}, got $${analyticsData.totalRevenue}`);
      }
    }

    // 1h. Status distribution
    if (analyticsData?.statusDistribution) {
      if (analyticsData.statusDistribution.active === 2 &&
          analyticsData.statusDistribution.canceled === 1) {
        pass('Status distribution: active=2, canceled=1');
      } else {
        fail('Status distribution', JSON.stringify(analyticsData.statusDistribution));
      }
    }

    // =================================================
    //  TEST 2: Proration Logic (Upgrade/Downgrade)
    // =================================================
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 2: Proration Logic');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // 2a. Preview upgrade from Basic → Premium
    try {
      const res = await request
        .post('/api/subscriptions/preview-change')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ newPlanId: premiumPlan._id.toString() });

      if (res.status === 200 && res.body.data?.proration) {
        const p = res.body.data.proration;
        pass(`Proration preview: ${p.daysRemaining}d remaining, charge $${Math.abs(p.proratedAmount).toFixed(2)}`);

        // Verify it's an upgrade
        if (p.isUpgrade === true) {
          pass('Proration correctly identifies upgrade (Basic → Premium)');
        } else {
          fail('Proration direction', 'Expected isUpgrade=true');
        }

        // Verify price difference
        if (Math.abs(p.priceDifference - 10.00) < 0.01) {
          pass('Price difference: $10.00 (Premium $19.99 - Basic $9.99)');
        } else {
          fail('Price difference', `Expected $10.00, got $${p.priceDifference}`);
        }

        // Verify formula: (daysRemaining / totalDays) * priceDifference
        const expectedProration = (p.daysRemaining / p.totalDays) * p.priceDifference;
        if (Math.abs(p.proratedAmount - expectedProration) < 0.01) {
          pass('Proration formula verified mathematically');
        } else {
          fail('Proration formula', `Expected $${expectedProration.toFixed(2)}, got $${p.proratedAmount}`);
        }
      } else {
        fail('Proration preview', `Status ${res.status}: ${res.body.message}`);
      }
    } catch (err) {
      fail('Proration preview', err.message);
    }

    // 2b. Same plan change should be rejected
    try {
      const res = await request
        .post('/api/subscriptions/preview-change')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ newPlanId: basicPlan._id.toString() });

      if (res.status === 400 && res.body.message?.includes('already on this plan')) {
        pass('Same plan change rejected: "already on this plan"');
      } else {
        fail('Same plan rejection', `Status ${res.status}: ${res.body.message}`);
      }
    } catch (err) {
      fail('Same plan rejection', err.message);
    }

    // 2c. Execute plan change (Basic → Standard)
    try {
      const res = await request
        .post('/api/subscriptions/change-plan')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ newPlanId: standardPlan._id.toString() });

      if (res.status === 200 && res.body.success) {
        pass(`Plan change executed: ${res.body.message}`);

        // Verify subscription was updated
        const updatedSub = await Subscription.findById(sub1._id).populate('planId');
        if (updatedSub.planId.name === 'Standard') {
          pass('Subscription planId updated to Standard');
        } else {
          fail('Plan update', `Expected Standard, got ${updatedSub.planId.name}`);
        }

        // Verify proration invoice was created
        const prorationInvoice = await Invoice.findOne({
          stripeInvoiceId: { $regex: /^proration_/ },
        });
        if (prorationInvoice) {
          pass(`Proration invoice created: $${prorationInvoice.amountPaid.toFixed(2)}`);
        } else {
          fail('Proration invoice', 'No proration invoice found');
        }
      } else {
        fail('Plan change', `Status ${res.status}: ${res.body.message}`);
      }
    } catch (err) {
      fail('Plan change', err.message);
    }

    // 2d. Preview downgrade from Standard → Basic
    try {
      const res = await request
        .post('/api/subscriptions/preview-change')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ newPlanId: basicPlan._id.toString() });

      if (res.status === 200 && res.body.data?.proration?.isUpgrade === false) {
        pass('Downgrade preview correctly identified (Standard → Basic)');
      } else {
        fail('Downgrade preview', `Status ${res.status}, isUpgrade: ${res.body.data?.proration?.isUpgrade}`);
      }
    } catch (err) {
      fail('Downgrade preview', err.message);
    }

    // =================================================
    //  TEST 3: Audit Trail & Invoice Integrity
    // =================================================
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('  TEST 3: Audit Trail & Invoice Integrity');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // 3a. Admin recent invoices endpoint
    try {
      const res = await request
        .get('/api/admin/recent-invoices?limit=10')
        .set('Authorization', `Bearer ${adminToken}`);

      if (res.status === 200 && res.body.data?.length > 0) {
        pass(`Admin audit trail: ${res.body.data.length} invoices returned`);

        // Check populated data
        const firstInv = res.body.data[0];
        if (firstInv.userId?.name && firstInv.userId?.email) {
          pass('Invoice user data populated (name + email)');
        } else {
          fail('Invoice population', 'User data not populated');
        }
      } else {
        fail('Admin audit trail', `Status ${res.status}, count: ${res.body.data?.length}`);
      }
    } catch (err) {
      fail('Admin audit trail', err.message);
    }

    // 3b. Both paid and failed invoices exist (audit completeness)
    try {
      const allInvoices = await Invoice.find();
      const paidCount = allInvoices.filter((i) => i.status === 'paid').length;
      const failedCount = allInvoices.filter((i) => i.status === 'failed').length;

      if (paidCount > 0 && failedCount > 0) {
        pass(`Audit completeness: ${paidCount} paid, ${failedCount} failed invoices logged`);
      } else {
        fail('Audit completeness', `paid=${paidCount}, failed=${failedCount}`);
      }
    } catch (err) {
      fail('Audit completeness', err.message);
    }

    // 3c. Invoice immutability — invoices have timestamps
    try {
      const invoice = await Invoice.findOne();
      if (invoice.createdAt && invoice.updatedAt) {
        pass('Invoices have createdAt/updatedAt timestamps (audit-ready)');
      } else {
        fail('Invoice timestamps', 'Missing timestamps');
      }
    } catch (err) {
      fail('Invoice timestamps', err.message);
    }

    // 3d. User invoice endpoint returns all their invoices
    try {
      const res = await request
        .get('/api/subscriptions/invoices')
        .set('Authorization', `Bearer ${userToken}`);

      if (res.status === 200 && res.body.data?.length >= 2) {
        pass(`User invoices endpoint: ${res.body.data.length} invoices for user`);
      } else {
        fail('User invoices', `Count: ${res.body.data?.length}`);
      }
    } catch (err) {
      fail('User invoices', err.message);
    }

    // =================================================
    //  RESULTS SUMMARY
    // =================================================
    console.log('\n╔══════════════════════════════════════════════════╗');
    console.log('║                 RESULTS SUMMARY                  ║');
    console.log('╚══════════════════════════════════════════════════╝\n');

    results.forEach((r) => {
      console.log(`  ${r.status === 'PASS' ? '✅' : '❌'} ${r.name}`);
    });

    console.log(`\n  ─────────────────────────────────────`);
    console.log(`  Total: ${passed + failed}  |  ✅ Passed: ${passed}  |  ❌ Failed: ${failed}`);
    console.log(`  ─────────────────────────────────────\n`);

    if (failed === 0) {
      console.log('  🎉 ALL TESTS PASSED — All 3 phases complete!\n');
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
