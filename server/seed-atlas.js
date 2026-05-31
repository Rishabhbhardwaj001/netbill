require('node:dns').setServers(['8.8.8.8', '1.1.1.1']);
/**
 * Atlas Production Database Seeder
 * Populates 3 Plans, 100 Test Users with varying subscriptions, and 300 Invoices.
 * Run: node seed-atlas.js
 */
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');

dotenv.config();

const User = require('./models/User');
const Plan = require('./models/Plan');
const Subscription = require('./models/Subscription');
const Invoice = require('./models/Invoice');

const seedAtlas = async () => {
  try {
    console.log('⏳ Connecting to MongoDB Atlas...');
    await mongoose.connect(process.env.MONGO_URI, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
    });
    console.log('🚀 Connected to MongoDB Atlas');

    // Wipe existing data for a clean slate
    console.log('🧹 Clearing existing data...');
    await User.deleteMany();
    await Plan.deleteMany();
    await Subscription.deleteMany();
    await Invoice.deleteMany();

    // ── 1. Create Plans ────────────────────────────
    console.log('📦 Creating Plans...');
    const plansData = [
      {
        name: 'Basic',
        price: 9.99,
        maxScreens: 1,
        resolution: '720p',
        features: ['1 screen', '720p resolution', 'Watch on phone & tablet'],
      },
      {
        name: 'Standard',
        price: 14.99,
        maxScreens: 2,
        resolution: '1080p',
        features: ['2 screens', '1080p resolution', 'Watch on any device', 'Download content'],
      },
      {
        name: 'Premium',
        price: 19.99,
        maxScreens: 4,
        resolution: '4K',
        features: ['4 screens', '4K + HDR', 'Watch on any device', 'Download content', 'Spatial Audio'],
      },
    ];
    const createdPlans = await Plan.create(plansData);
    const planIds = createdPlans.map(p => p._id);

    // ── 2. Create Admin & Test Users ───────────────
    console.log('👥 Creating Users (1 Admin, 99 Users)...');
    const usersData = [];

    // 1 Admin
    usersData.push({
      name: 'Super Admin',
      email: 'admin@netflix.com',
      password: 'password123', // Mongoose pre-save hook will hash this
      role: 'admin',
    });

    // 99 Regular Users
    for (let i = 1; i <= 99; i++) {
      usersData.push({
        name: `Test User ${i}`,
        email: `user${i}@test.com`,
        password: 'password123', // Mongoose pre-save hook will hash this
        role: 'user',
        // Give a few users some active sessions to simulate "Power Users"
        activeSessionIds: i % 3 === 0 ? [`session_fake_${i}_a`, `session_fake_${i}_b`] : [],
      });
    }

    const createdUsers = await User.create(usersData);
    const regularUsers = createdUsers.filter(u => u.role === 'user');

    // ── 3. Create Subscriptions ────────────────────
    console.log('🎟️ Creating Subscriptions (varying states)...');
    const subscriptionsData = [];
    const now = new Date();

    regularUsers.forEach((user, index) => {
      let status = 'active';
      let plan = createdPlans[index % 3]; // Distribute plans evenly
      let periodStart = new Date();
      periodStart.setDate(periodStart.getDate() - (Math.floor(Math.random() * 20) + 1)); // Started 1-20 days ago
      let periodEnd = new Date(periodStart);
      periodEnd.setMonth(periodEnd.getMonth() + 1);
      let canceledAt = null;

      // Introduce varying states
      const rand = Math.random();
      if (rand < 0.1) {
        status = 'canceled';
        canceledAt = new Date();
      } else if (rand < 0.25) {
        status = 'past_due';
      }

      subscriptionsData.push({
        userId: user._id,
        planId: plan._id,
        status,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        canceledAt,
        stripeSubscriptionId: `sub_fake_${index}`,
      });
    });

    const createdSubs = await Subscription.create(subscriptionsData);

    // ── 4. Create Invoices ─────────────────────────
    console.log('🧾 Creating 300 Sample Invoices...');
    const invoicesData = [];

    // We want 300 invoices. Let's create multiple per user.
    for (let i = 0; i < 300; i++) {
      const sub = createdSubs[i % createdSubs.length];
      const plan = createdPlans.find(p => p._id.toString() === sub.planId.toString());

      let invoiceStatus = 'paid';
      // Make ~10% of invoices fail
      if (i % 10 === 0) invoiceStatus = 'failed';

      let invoiceDate = new Date();
      invoiceDate.setDate(invoiceDate.getDate() - (Math.floor(Math.random() * 180))); // Spread over 6 months

      invoicesData.push({
        userId: sub.userId,
        subscriptionId: sub._id,
        amountPaid: invoiceStatus === 'paid' ? plan.price : 0,
        currency: 'usd',
        status: invoiceStatus,
        invoiceDate,
        stripeInvoiceId: `in_fake_${Math.random().toString(36).substring(7)}`,
      });
    }

    await Invoice.create(invoicesData);

    console.log('✅ Atlas Database Seeded Successfully!');
    console.log('-------------------------------------------');
    console.log(`Plans: ${createdPlans.length}`);
    console.log(`Users: ${createdUsers.length}`);
    console.log(`Subscriptions: ${createdSubs.length}`);
    console.log(`Invoices: ${invoicesData.length}`);
    console.log('-------------------------------------------');
    console.log('Admin login: admin@netflix.com / password123');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error seeding database:', error);
    process.exit(1);
  }
};

seedAtlas();
