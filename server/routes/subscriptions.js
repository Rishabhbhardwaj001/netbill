const express = require('express');
const Subscription = require('../models/Subscription');
const Invoice = require('../models/Invoice');
const Plan = require('../models/Plan');
const { protect } = require('../middleware/auth');

const router = express.Router();

/**
 * @route   POST /api/subscriptions/checkout
 * @desc    Create a Stripe Checkout Session for subscribing to a plan
 * @access  Private
 */
router.post('/checkout', protect, async (req, res) => {
  try {
    const { planId } = req.body;

    // Validate plan exists
    const plan = await Plan.findById(planId);
    if (!plan) {
      return res.status(404).json({
        success: false,
        message: 'Plan not found',
      });
    }

    // Check if user already has an active subscription
    const existingSub = await Subscription.findOne({
      userId: req.user._id,
      status: { $in: ['active', 'trialing'] },
    });

    if (existingSub) {
      return res.status(400).json({
        success: false,
        message: 'You already have an active subscription. Please cancel it first or change your plan.',
      });
    }

    // If Stripe price ID is configured, create a real Checkout Session
    if (plan.stripePriceId && process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes('REPLACE')) {
      const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

      const session = await stripe.checkout.sessions.create({
        customer: req.user.stripeCustomerId,
        mode: 'subscription',
        payment_method_types: ['card'],
        line_items: [
          {
            price: plan.stripePriceId,
            quantity: 1,
          },
        ],
        success_url: `${process.env.CLIENT_URL}/dashboard?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.CLIENT_URL}/plans`,
        metadata: {
          userId: req.user._id.toString(),
          planId: plan._id.toString(),
        },
      });

      return res.json({
        success: true,
        data: { sessionUrl: session.url, sessionId: session.id },
      });
    }

    // Fallback: Demo mode — create subscription directly without Stripe
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + 1);

    const subscription = await Subscription.create({
      userId: req.user._id,
      planId: plan._id,
      status: 'active',
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      stripeSubscriptionId: `demo_sub_${Date.now()}`,
    });

    // Create an invoice record for this subscription
    await Invoice.create({
      userId: req.user._id,
      subscriptionId: subscription._id,
      amountPaid: plan.price,
      currency: 'usd',
      status: 'paid',
      invoiceDate: now,
      stripeInvoiceId: `demo_inv_${Date.now()}`,
    });

    res.status(201).json({
      success: true,
      message: 'Subscription created successfully (demo mode)',
      data: subscription,
    });
  } catch (error) {
    console.error('Checkout error:', error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

/**
 * @route   GET /api/subscriptions/current
 * @desc    Get the current user's active subscription with plan details
 * @access  Private
 */
router.get('/current', protect, async (req, res) => {
  try {
    const subscription = await Subscription.findOne({
      userId: req.user._id,
      status: { $in: ['active', 'trialing', 'past_due'] },
    }).populate('planId');

    if (!subscription) {
      return res.json({
        success: true,
        data: null,
        message: 'No active subscription found',
      });
    }

    res.json({
      success: true,
      data: subscription,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

/**
 * @route   POST /api/subscriptions/cancel
 * @desc    Cancel the current subscription
 * @access  Private
 */
router.post('/cancel', protect, async (req, res) => {
  try {
    const subscription = await Subscription.findOne({
      userId: req.user._id,
      status: { $in: ['active', 'trialing'] },
    });

    if (!subscription) {
      return res.status(404).json({
        success: false,
        message: 'No active subscription to cancel',
      });
    }

    // If connected to Stripe, cancel there too
    if (
      subscription.stripeSubscriptionId &&
      !subscription.stripeSubscriptionId.startsWith('demo_') &&
      process.env.STRIPE_SECRET_KEY &&
      !process.env.STRIPE_SECRET_KEY.includes('REPLACE')
    ) {
      try {
        const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
        await stripe.subscriptions.cancel(subscription.stripeSubscriptionId);
      } catch (stripeErr) {
        console.warn('⚠️  Stripe cancellation failed:', stripeErr.message);
      }
    }

    // Update local subscription record
    subscription.status = 'canceled';
    subscription.canceledAt = new Date();
    await subscription.save();

    res.json({
      success: true,
      message: 'Subscription canceled successfully',
      data: subscription,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

/**
 * @route   GET /api/subscriptions/invoices
 * @desc    Get invoice history for the current user
 * @access  Private
 */
router.get('/invoices', protect, async (req, res) => {
  try {
    const invoices = await Invoice.find({ userId: req.user._id })
      .populate('subscriptionId')
      .sort({ invoiceDate: -1 });

    res.json({
      success: true,
      count: invoices.length,
      data: invoices,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

/**
 * @route   GET /api/subscriptions/check-access
 * @desc    The "Check" Middleware — verify subscription is active before playback
 * @access  Private
 */
router.get('/check-access', protect, async (req, res) => {
  try {
    const subscription = await Subscription.findOne({
      userId: req.user._id,
      status: 'active',
    }).populate('planId');

    // Check 1: Does the user have an active subscription?
    if (!subscription) {
      return res.json({
        success: true,
        data: {
          hasAccess: false,
          reason: 'No active subscription found',
        },
      });
    }

    // Check 2: Is the billing period still valid?
    if (new Date() > new Date(subscription.currentPeriodEnd)) {
      return res.json({
        success: true,
        data: {
          hasAccess: false,
          reason: 'Subscription period has expired',
        },
      });
    }

    // Check 3: Has the user exceeded the screen limit?
    const user = req.user;
    const maxScreens = subscription.planId.maxScreens;
    if (user.activeSessionIds.length >= maxScreens) {
      return res.json({
        success: true,
        data: {
          hasAccess: false,
          reason: `Screen limit reached (${user.activeSessionIds.length}/${maxScreens})`,
          maxScreens,
          activeSessions: user.activeSessionIds.length,
        },
      });
    }

    // All checks passed
    res.json({
      success: true,
      data: {
        hasAccess: true,
        plan: subscription.planId.name,
        maxScreens,
        activeSessions: user.activeSessionIds.length,
        periodEnd: subscription.currentPeriodEnd,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

/**
 * @route   POST /api/subscriptions/preview-change
 * @desc    Preview proration for a plan change (upgrade/downgrade)
 * @access  Private
 */
router.post('/preview-change', protect, async (req, res) => {
  try {
    const { newPlanId } = req.body;

    // Get current active subscription
    const subscription = await Subscription.findOne({
      userId: req.user._id,
      status: 'active',
    }).populate('planId');

    if (!subscription) {
      return res.status(404).json({
        success: false,
        message: 'No active subscription to change',
      });
    }

    // Get new plan
    const newPlan = await Plan.findById(newPlanId);
    if (!newPlan) {
      return res.status(404).json({
        success: false,
        message: 'Target plan not found',
      });
    }

    const oldPlan = subscription.planId;

    if (oldPlan._id.toString() === newPlan._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'You are already on this plan',
      });
    }

    // Calculate proration
    const now = new Date();
    const periodStart = new Date(subscription.currentPeriodStart);
    const periodEnd = new Date(subscription.currentPeriodEnd);
    const totalDays = Math.ceil((periodEnd - periodStart) / (1000 * 60 * 60 * 24));
    const daysUsed = Math.ceil((now - periodStart) / (1000 * 60 * 60 * 24));
    const daysRemaining = Math.max(totalDays - daysUsed, 0);

    // Proration formula: (daysRemaining / totalDays) * (newPrice - oldPrice)
    const priceDifference = newPlan.price - oldPlan.price;
    const proratedAmount = (daysRemaining / totalDays) * priceDifference;
    const isUpgrade = priceDifference > 0;

    res.json({
      success: true,
      data: {
        currentPlan: {
          name: oldPlan.name,
          price: oldPlan.price,
        },
        newPlan: {
          name: newPlan.name,
          price: newPlan.price,
        },
        proration: {
          totalDays,
          daysUsed,
          daysRemaining,
          priceDifference: parseFloat(priceDifference.toFixed(2)),
          proratedAmount: parseFloat(proratedAmount.toFixed(2)),
          isUpgrade,
          description: isUpgrade
            ? `You'll be charged $${Math.abs(proratedAmount).toFixed(2)} for the remaining ${daysRemaining} days`
            : `You'll receive $${Math.abs(proratedAmount).toFixed(2)} credit for the remaining ${daysRemaining} days`,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * @route   POST /api/subscriptions/change-plan
 * @desc    Execute a plan change (upgrade or downgrade) with proration
 * @access  Private
 */
router.post('/change-plan', protect, async (req, res) => {
  try {
    const { newPlanId } = req.body;

    const subscription = await Subscription.findOne({
      userId: req.user._id,
      status: 'active',
    }).populate('planId');

    if (!subscription) {
      return res.status(404).json({
        success: false,
        message: 'No active subscription to change',
      });
    }

    const newPlan = await Plan.findById(newPlanId);
    if (!newPlan) {
      return res.status(404).json({
        success: false,
        message: 'Target plan not found',
      });
    }

    const oldPlan = subscription.planId;

    if (oldPlan._id.toString() === newPlan._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'You are already on this plan',
      });
    }

    // Calculate proration
    const now = new Date();
    const periodStart = new Date(subscription.currentPeriodStart);
    const periodEnd = new Date(subscription.currentPeriodEnd);
    const totalDays = Math.ceil((periodEnd - periodStart) / (1000 * 60 * 60 * 24));
    const daysUsed = Math.ceil((now - periodStart) / (1000 * 60 * 60 * 24));
    const daysRemaining = Math.max(totalDays - daysUsed, 0);

    const priceDifference = newPlan.price - oldPlan.price;
    const proratedAmount = parseFloat(
      ((daysRemaining / totalDays) * priceDifference).toFixed(2)
    );

    // Update the subscription to the new plan
    subscription.planId = newPlan._id;
    await subscription.save();

    // Create a proration invoice
    await Invoice.create({
      userId: req.user._id,
      subscriptionId: subscription._id,
      amountPaid: Math.abs(proratedAmount),
      currency: 'usd',
      status: proratedAmount >= 0 ? 'paid' : 'paid',
      invoiceDate: now,
      stripeInvoiceId: `proration_${Date.now()}`,
    });

    res.json({
      success: true,
      message: `Successfully ${priceDifference > 0 ? 'upgraded' : 'downgraded'} to ${newPlan.name}`,
      data: {
        subscription: await Subscription.findById(subscription._id).populate('planId'),
        proratedAmount,
        isUpgrade: priceDifference > 0,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;

