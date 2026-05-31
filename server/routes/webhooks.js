const express = require('express');
const Subscription = require('../models/Subscription');
const Invoice = require('../models/Invoice');
const User = require('../models/User');
const Plan = require('../models/Plan');

const router = express.Router();

/**
 * @route   POST /api/webhooks/stripe
 * @desc    Handle Stripe webhook events for automated subscription state management
 * @access  Public (verified by Stripe signature)
 *
 * IMPORTANT: This route uses express.raw() body parser, NOT express.json().
 *            It must be mounted BEFORE the global JSON parser in server.js.
 */
router.post('/stripe', async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const hasRealStripe =
    process.env.STRIPE_SECRET_KEY &&
    !process.env.STRIPE_SECRET_KEY.includes('REPLACE');

  let event;

  // ─── 1. Verify the webhook signature ───────────────
  if (hasRealStripe && webhookSecret && !webhookSecret.includes('REPLACE')) {
    try {
      const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
      event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
    } catch (err) {
      console.error('⚠️  Webhook signature verification failed:', err.message);
      return res.status(400).json({ error: `Webhook Error: ${err.message}` });
    }
  } else {
    // Demo mode — parse raw body as JSON (no signature verification)
    try {
      event = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (Buffer.isBuffer(req.body)) {
        event = JSON.parse(req.body.toString());
      }
    } catch (err) {
      return res.status(400).json({ error: 'Invalid webhook payload' });
    }
  }

  console.log(`📩 Webhook received: ${event.type}`);

  // ─── 2. Process the event ──────────────────────────
  try {
    switch (event.type) {
      // ── Checkout completed — activate subscription ──
      case 'checkout.session.completed': {
        await handleCheckoutCompleted(event.data.object);
        break;
      }

      // ── Payment succeeded — renew / confirm active ──
      case 'invoice.payment_succeeded': {
        await handlePaymentSucceeded(event.data.object);
        break;
      }

      // ── Payment failed — mark as past_due ──
      case 'invoice.payment_failed': {
        await handlePaymentFailed(event.data.object);
        break;
      }

      // ── Subscription updated — sync status & dates ──
      case 'customer.subscription.updated': {
        await handleSubscriptionUpdated(event.data.object);
        break;
      }

      // ── Subscription deleted — cancel ──
      case 'customer.subscription.deleted': {
        await handleSubscriptionDeleted(event.data.object);
        break;
      }

      default:
        console.log(`ℹ️  Unhandled event type: ${event.type}`);
    }
  } catch (err) {
    console.error(`❌ Error processing ${event.type}:`, err.message);
    // Return 200 anyway to prevent Stripe from retrying
    // (we log the error for debugging)
  }

  // Always respond 200 to acknowledge receipt
  res.status(200).json({ received: true });
});

// ═══════════════════════════════════════════════════════
//  Event Handlers
// ═══════════════════════════════════════════════════════

/**
 * checkout.session.completed
 * Fires when a user completes the Stripe Checkout flow.
 * Creates or activates the local subscription record.
 */
async function handleCheckoutCompleted(session) {
  const userId = session.metadata?.userId;
  const planId = session.metadata?.planId;
  const stripeSubscriptionId = session.subscription;
  const stripeCustomerId = session.customer;

  if (!userId || !planId) {
    console.warn('⚠️  checkout.session.completed missing userId/planId in metadata');
    return;
  }

  // Check if subscription already exists (idempotency)
  const existing = await Subscription.findOne({ stripeSubscriptionId });
  if (existing) {
    console.log('ℹ️  Subscription already exists for this checkout session (idempotent skip)');
    return;
  }

  // Fetch the Stripe subscription to get period dates
  let periodStart = new Date();
  let periodEnd = new Date();
  periodEnd.setMonth(periodEnd.getMonth() + 1);

  if (stripeSubscriptionId && process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes('REPLACE')) {
    try {
      const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
      const stripeSub = await stripe.subscriptions.retrieve(stripeSubscriptionId);
      periodStart = new Date(stripeSub.current_period_start * 1000);
      periodEnd = new Date(stripeSub.current_period_end * 1000);
    } catch (err) {
      console.warn('⚠️  Could not fetch Stripe subscription details:', err.message);
    }
  }

  // Cancel any existing active subscriptions for this user
  await Subscription.updateMany(
    { userId, status: { $in: ['active', 'trialing', 'incomplete'] } },
    { status: 'canceled', canceledAt: new Date() }
  );

  // Create the subscription
  const subscription = await Subscription.create({
    userId,
    planId,
    stripeSubscriptionId: stripeSubscriptionId || `stripe_sub_${Date.now()}`,
    status: 'active',
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
  });

  // Link Stripe customer ID to user if not already set
  if (stripeCustomerId) {
    await User.findByIdAndUpdate(userId, { stripeCustomerId });
  }

  // Create an invoice record
  const plan = await Plan.findById(planId);
  if (plan) {
    await Invoice.create({
      userId,
      subscriptionId: subscription._id,
      amountPaid: plan.price,
      currency: 'usd',
      status: 'paid',
      invoiceDate: new Date(),
      stripeInvoiceId: `checkout_inv_${Date.now()}`,
    });
  }

  console.log(`✅ Subscription activated for user ${userId} on plan ${planId}`);
}

/**
 * invoice.payment_succeeded
 * Fires on successful recurring payment — confirms subscription is active.
 */
async function handlePaymentSucceeded(invoice) {
  const stripeSubscriptionId = invoice.subscription;
  if (!stripeSubscriptionId) return;

  const subscription = await Subscription.findOne({ stripeSubscriptionId });
  if (!subscription) {
    console.warn(`⚠️  No local subscription found for ${stripeSubscriptionId}`);
    return;
  }

  // Transition: incomplete → active, or past_due → active
  if (subscription.status !== 'active') {
    subscription.status = 'active';
  }

  // Update period dates if available
  if (invoice.period_start) {
    subscription.currentPeriodStart = new Date(invoice.period_start * 1000);
  }
  if (invoice.period_end) {
    subscription.currentPeriodEnd = new Date(invoice.period_end * 1000);
  }

  await subscription.save();

  // Log the successful invoice
  await Invoice.create({
    userId: subscription.userId,
    subscriptionId: subscription._id,
    amountPaid: (invoice.amount_paid || 0) / 100, // Stripe uses cents
    currency: invoice.currency || 'usd',
    status: 'paid',
    invoiceDate: new Date(),
    stripeInvoiceId: invoice.id,
    pdfUrl: invoice.invoice_pdf || null,
  });

  console.log(`✅ Payment succeeded — subscription ${stripeSubscriptionId} → active`);
}

/**
 * invoice.payment_failed
 * Fires when a recurring payment fails (e.g., expired card).
 * Transitions subscription to past_due.
 */
async function handlePaymentFailed(invoice) {
  const stripeSubscriptionId = invoice.subscription;
  if (!stripeSubscriptionId) return;

  const subscription = await Subscription.findOne({ stripeSubscriptionId });
  if (!subscription) {
    console.warn(`⚠️  No local subscription found for ${stripeSubscriptionId}`);
    return;
  }

  // Transition: active → past_due
  subscription.status = 'past_due';
  await subscription.save();

  // Log the failed invoice
  await Invoice.create({
    userId: subscription.userId,
    subscriptionId: subscription._id,
    amountPaid: (invoice.amount_due || 0) / 100,
    currency: invoice.currency || 'usd',
    status: 'failed',
    invoiceDate: new Date(),
    stripeInvoiceId: invoice.id,
  });

  console.log(`⚠️  Payment failed — subscription ${stripeSubscriptionId} → past_due`);
}

/**
 * customer.subscription.updated
 * Fires when Stripe updates subscription details (plan change, status change, etc.).
 * Syncs local status and period dates.
 */
async function handleSubscriptionUpdated(stripeSubObj) {
  const subscription = await Subscription.findOne({
    stripeSubscriptionId: stripeSubObj.id,
  });
  if (!subscription) return;

  // Map Stripe status to our local status enum
  const statusMap = {
    active: 'active',
    past_due: 'past_due',
    canceled: 'canceled',
    incomplete: 'incomplete',
    trialing: 'trialing',
    incomplete_expired: 'canceled',
    unpaid: 'past_due',
  };

  const newStatus = statusMap[stripeSubObj.status] || subscription.status;
  subscription.status = newStatus;

  if (stripeSubObj.current_period_start) {
    subscription.currentPeriodStart = new Date(stripeSubObj.current_period_start * 1000);
  }
  if (stripeSubObj.current_period_end) {
    subscription.currentPeriodEnd = new Date(stripeSubObj.current_period_end * 1000);
  }
  if (stripeSubObj.canceled_at) {
    subscription.canceledAt = new Date(stripeSubObj.canceled_at * 1000);
  }

  await subscription.save();
  console.log(`🔄 Subscription ${stripeSubObj.id} synced → ${newStatus}`);
}

/**
 * customer.subscription.deleted
 * Fires when a subscription is fully canceled/deleted in Stripe.
 */
async function handleSubscriptionDeleted(stripeSubObj) {
  const subscription = await Subscription.findOne({
    stripeSubscriptionId: stripeSubObj.id,
  });
  if (!subscription) return;

  subscription.status = 'canceled';
  subscription.canceledAt = new Date();
  await subscription.save();

  // Clear active sessions since access is revoked
  await User.findByIdAndUpdate(subscription.userId, {
    activeSessionIds: [],
  });

  console.log(`🛑 Subscription ${stripeSubObj.id} deleted → canceled`);
}

// ═══════════════════════════════════════════════════════
//  Demo Webhook Simulator Endpoint
// ═══════════════════════════════════════════════════════

/**
 * @route   POST /api/webhooks/simulate
 * @desc    Simulate a Stripe webhook event for demo/testing
 * @access  Public (for development only)
 */
router.post('/simulate', async (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(403).json({ error: 'Simulation disabled in production' });
  }

  const { eventType, data } = req.body;

  if (!eventType || !data) {
    return res.status(400).json({
      error: 'Required: eventType and data',
      example: {
        eventType: 'invoice.payment_failed',
        data: { subscription: 'demo_sub_123' },
      },
    });
  }

  console.log(`🧪 Simulating webhook: ${eventType}`);

  try {
    switch (eventType) {
      case 'checkout.session.completed':
        await handleCheckoutCompleted(data);
        break;
      case 'invoice.payment_succeeded':
        await handlePaymentSucceeded(data);
        break;
      case 'invoice.payment_failed':
        await handlePaymentFailed(data);
        break;
      case 'customer.subscription.updated':
        await handleSubscriptionUpdated(data);
        break;
      case 'customer.subscription.deleted':
        await handleSubscriptionDeleted(data);
        break;
      default:
        return res.status(400).json({ error: `Unknown event type: ${eventType}` });
    }

    res.json({ success: true, message: `Simulated ${eventType} processed` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
