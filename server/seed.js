/**
 * Database Seeder — seeds plans and an admin user for live demo.
 * Run:  node seed.js
 */
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');

dotenv.config();

const User = require('./models/User');
const Plan = require('./models/Plan');

async function seed() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('✅ Connected to MongoDB\n');

    // ── Seed Plans ──────────────────────────────
    const existingPlans = await Plan.countDocuments();
    if (existingPlans > 0) {
      console.log(`ℹ️  Plans already exist (${existingPlans} found). Skipping plan seed.`);
    } else {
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
          resolution: '4K + HDR',
          features: ['4 screens', '4K + HDR', 'Watch on any device', 'Download content', 'Spatial Audio'],
        },
      ]);
      console.log('✅ Plans seeded: Basic ($9.99), Standard ($14.99), Premium ($19.99)');
    }

    // ── Seed Admin User ─────────────────────────
    const existingAdmin = await User.findOne({ email: 'admin@netbill.com' }).setOptions({ includeSoftDeleted: true });
    if (existingAdmin) {
      console.log('ℹ️  Admin user already exists. Skipping admin seed.');
    } else {
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash('admin123', salt);

      await User.create({
        name: 'Admin User',
        email: 'admin@netbill.com',
        password: hashedPassword,
        role: 'admin',
      });
      console.log('✅ Admin user created: admin@netbill.com / admin123');
    }

    console.log('\n🎉 Seed complete! Ready for live demo.\n');
    console.log('   Admin login:  admin@netbill.com / admin123');
    console.log('   Register a new user through the UI to test the full flow.\n');

  } catch (err) {
    console.error('❌ Seed error:', err.message);
  } finally {
    await mongoose.connection.close();
  }
}

seed();
