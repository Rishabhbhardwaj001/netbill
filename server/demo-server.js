/**
 * =====================================================
 *  Live Demo Server — Uses in-memory MongoDB
 * =====================================================
 *
 * Starts an in-memory MongoDB, seeds data, and runs
 * the Express server. No local MongoDB needed.
 *
 * Run:  node demo-server.js
 */
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');

dotenv.config();

async function startDemo() {
  console.log('\n╔══════════════════════════════════════════════════╗');
  console.log('║     NetBill — Live Demo Server                   ║');
  console.log('╚══════════════════════════════════════════════════╝\n');

  // ── 1. Start in-memory MongoDB ─────────────────
  console.log('  ⏳ Starting in-memory MongoDB...');
  const mongoServer = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongoServer.getUri();
  console.log(`  ✅ MongoDB running at ${mongoServer.getUri()}\n`);

  // ── 2. Load and start Express ──────────────────
  const app = require('./server');
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once('connected', resolve);
    mongoose.connection.once('error', reject);
    setTimeout(() => reject(new Error('MongoDB connection timeout')), 15000);
  });

  // ── 3. Seed Plans ─────────────────────────────
  const Plan = require('./models/Plan');
  const User = require('./models/User');

  const existingPlans = await Plan.countDocuments();
  if (existingPlans === 0) {
    await Plan.create([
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
    ]);
    console.log('  ✅ Plans seeded: Basic ($9.99), Standard ($14.99), Premium ($19.99)');
  }

  // ── 4. Seed Admin User ────────────────────────
  const existingAdmin = await User.findOne({ email: 'admin@netbill.com' });
  if (!existingAdmin) {
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash('admin123', salt);
    await User.create({
      name: 'Admin User',
      email: 'admin@netbill.com',
      password: hashedPassword,
      role: 'admin',
    });
    console.log('  ✅ Admin user seeded');
  }

  // ── 5. Start Listening ────────────────────────
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log('\n  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`  🚀 Backend running:   http://localhost:${PORT}/api`);
    console.log(`  🔗 Frontend (Vite):   http://localhost:5173`);
    console.log('  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    console.log('  📋 DEMO ACCOUNTS:');
    console.log('  ┌──────────────────────────────────────────┐');
    console.log('  │  Admin:  admin@netbill.com / admin123    │');
    console.log('  │  User:   Register a new account via UI   │');
    console.log('  └──────────────────────────────────────────┘\n');
    console.log('  📡 Stripe: Running in DEMO MODE (no real keys needed)');
    console.log('  🔔 Webhooks: Use POST /api/webhooks/simulate to test');
    console.log('  ⚡ Sessions: Atomic concurrency with screen limits\n');
    console.log('  Press Ctrl+C to stop.\n');
  });

  // Graceful shutdown
  process.on('SIGINT', async () => {
    console.log('\n  Shutting down...');
    await mongoose.connection.close();
    await mongoServer.stop();
    process.exit(0);
  });
}

startDemo().catch((err) => {
  console.error('❌ Demo start failed:', err);
  process.exit(1);
});
