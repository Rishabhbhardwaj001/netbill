const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

// Load env vars
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const Plan = require('../models/Plan');
const connectDB = require('../config/db');

const plans = [
  {
    name: 'Basic',
    price: 9.99,
    maxScreens: 1,
    resolution: '480p',
    stripePriceId: null,
    features: [
      'Watch on 1 device at a time',
      'SD quality (480p)',
      'Download on 1 phone or tablet',
      'Unlimited movies and TV shows',
    ],
  },
  {
    name: 'Standard',
    price: 14.99,
    maxScreens: 2,
    resolution: '1080p',
    stripePriceId: null,
    features: [
      'Watch on 2 devices at a time',
      'Full HD quality (1080p)',
      'Download on 2 phones or tablets',
      'Unlimited movies and TV shows',
      'Ad-free experience',
    ],
  },
  {
    name: 'Premium',
    price: 19.99,
    maxScreens: 4,
    resolution: '4K',
    stripePriceId: null,
    features: [
      'Watch on 4 devices at a time',
      'Ultra HD (4K) + HDR quality',
      'Download on 6 phones or tablets',
      'Unlimited movies and TV shows',
      'Ad-free experience',
      'Spatial Audio',
    ],
  },
];

const seedPlans = async () => {
  try {
    await connectDB();

    // Clear existing plans
    await Plan.deleteMany({});
    console.log('🗑️  Cleared existing plans');

    // Insert new plans
    const createdPlans = await Plan.insertMany(plans);
    console.log(`✅ Seeded ${createdPlans.length} plans:`);
    createdPlans.forEach((plan) => {
      console.log(`   - ${plan.name}: $${plan.price}/mo (${plan.maxScreens} screens, ${plan.resolution})`);
    });

    process.exit(0);
  } catch (error) {
    console.error('❌ Seed error:', error.message);
    process.exit(1);
  }
};

seedPlans();
