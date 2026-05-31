const Subscription = require('../models/Subscription');

/**
 * Check Subscription Middleware
 *
 * Reusable Express middleware that verifies:
 * 1. User has an active subscription
 * 2. The billing period has not expired (currentPeriodEnd is in the future)
 *
 * On success, attaches req.subscription and req.plan for downstream handlers.
 * On failure, returns 403 with a descriptive reason.
 *
 * Usage:
 *   const { checkSubscription } = require('../middleware/checkSubscription');
 *   router.get('/premium-content', protect, checkSubscription, handler);
 */
const checkSubscription = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Not authenticated',
      });
    }

    // Find the user's active subscription
    const subscription = await Subscription.findOne({
      userId: req.user._id,
      status: 'active',
    }).populate('planId');

    // Check 1: Does the user have an active subscription?
    if (!subscription) {
      return res.status(403).json({
        success: false,
        message: 'No active subscription found',
        code: 'NO_SUBSCRIPTION',
      });
    }

    // Check 2: Is the billing period still valid?
    const now = new Date();
    if (now > new Date(subscription.currentPeriodEnd)) {
      return res.status(403).json({
        success: false,
        message: 'Subscription period has expired',
        code: 'PERIOD_EXPIRED',
      });
    }

    // Attach subscription and plan to the request for downstream use
    req.subscription = subscription;
    req.plan = subscription.planId;

    next();
  } catch (error) {
    console.error('Subscription check error:', error);
    res.status(500).json({
      success: false,
      message: 'Error verifying subscription status',
    });
  }
};

module.exports = { checkSubscription };
