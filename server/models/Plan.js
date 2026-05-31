const mongoose = require('mongoose');

const planSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Plan name is required'],
      unique: true,
      trim: true,
    },
    price: {
      type: Number,
      required: [true, 'Price is required'],
      min: [0, 'Price cannot be negative'],
    },
    maxScreens: {
      type: Number,
      required: [true, 'Max screens is required'],
      min: [1, 'Must allow at least 1 screen'],
    },
    resolution: {
      type: String,
      required: [true, 'Resolution is required'],
      enum: ['480p', '720p', '1080p', '4K'],
    },
    stripePriceId: {
      type: String,
      default: null,
    },
    features: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

const Plan = mongoose.model('Plan', planSchema);

module.exports = Plan;
