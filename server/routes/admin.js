const express = require('express');
const Subscription = require('../models/Subscription');
const Invoice = require('../models/Invoice');
const User = require('../models/User');
const Plan = require('../models/Plan');
const { protect } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');

const router = express.Router();

// All admin routes require authentication + admin role
router.use(protect, authorize('admin'));

/**
 * @route   GET /api/admin/analytics
 * @desc    Get growth analytics: MRR, churn, subscriber counts, revenue
 * @access  Private/Admin
 */
router.get('/analytics', async (req, res) => {
  try {
    // ── 1. Monthly Recurring Revenue (MRR) ────────────
    // Sum the price of all plans with active subscriptions
    const mrrPipeline = await Subscription.aggregate([
      { $match: { status: 'active' } },
      {
        $lookup: {
          from: 'plans',
          localField: 'planId',
          foreignField: '_id',
          as: 'plan',
        },
      },
      { $unwind: '$plan' },
      {
        $group: {
          _id: null,
          mrr: { $sum: '$plan.price' },
          activeCount: { $sum: 1 },
        },
      },
    ]);

    const mrr = mrrPipeline.length > 0 ? mrrPipeline[0].mrr : 0;
    const activeSubscribers = mrrPipeline.length > 0 ? mrrPipeline[0].activeCount : 0;

    // ── 2. Churn Rate ─────────────────────────────────
    // Churn = canceled in last 30 days / (active + canceled in last 30 days)
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const churnPipeline = await Subscription.aggregate([
      {
        $match: {
          $or: [
            { status: 'active' },
            {
              status: 'canceled',
              canceledAt: { $gte: thirtyDaysAgo },
            },
          ],
        },
      },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
        },
      },
    ]);

    const activeSubs = churnPipeline.find((c) => c._id === 'active')?.count || 0;
    const canceledSubs = churnPipeline.find((c) => c._id === 'canceled')?.count || 0;
    const totalForChurn = activeSubs + canceledSubs;
    const churnRate = totalForChurn > 0
      ? ((canceledSubs / totalForChurn) * 100).toFixed(1)
      : '0.0';

    // ── 3. Revenue by Plan ────────────────────────────
    const revenueByPlan = await Subscription.aggregate([
      { $match: { status: 'active' } },
      {
        $lookup: {
          from: 'plans',
          localField: 'planId',
          foreignField: '_id',
          as: 'plan',
        },
      },
      { $unwind: '$plan' },
      {
        $group: {
          _id: '$plan.name',
          subscribers: { $sum: 1 },
          revenue: { $sum: '$plan.price' },
        },
      },
      { $sort: { revenue: -1 } },
    ]);

    // ── 4. Total Revenue (all paid invoices) ──────────
    const totalRevPipeline = await Invoice.aggregate([
      { $match: { status: 'paid' } },
      {
        $group: {
          _id: null,
          total: { $sum: '$amountPaid' },
          count: { $sum: 1 },
        },
      },
    ]);

    const totalRevenue = totalRevPipeline.length > 0 ? totalRevPipeline[0].total : 0;
    const totalInvoices = totalRevPipeline.length > 0 ? totalRevPipeline[0].count : 0;

    // ── 5. Revenue Over Time (last 6 months) ──────────
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

    const revenueOverTime = await Invoice.aggregate([
      {
        $match: {
          status: 'paid',
          invoiceDate: { $gte: sixMonthsAgo },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: '$invoiceDate' },
            month: { $month: '$invoiceDate' },
          },
          revenue: { $sum: '$amountPaid' },
          invoices: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
    ]);

    // ── 6. User Stats ─────────────────────────────────
    const totalUsers = await User.countDocuments();
    const totalPlans = await Plan.countDocuments();

    // ── 7. Subscription Status Distribution ───────────
    const statusDistribution = await Subscription.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
        },
      },
    ]);

    res.json({
      success: true,
      data: {
        mrr: parseFloat(mrr.toFixed(2)),
        activeSubscribers,
        churnRate: parseFloat(churnRate),
        canceledLast30Days: canceledSubs,
        totalRevenue: parseFloat(totalRevenue.toFixed(2)),
        totalInvoices,
        totalUsers,
        totalPlans,
        revenueByPlan,
        revenueOverTime: revenueOverTime.map((r) => ({
          month: `${r._id.year}-${String(r._id.month).padStart(2, '0')}`,
          revenue: parseFloat(r.revenue.toFixed(2)),
          invoices: r.invoices,
        })),
        statusDistribution: statusDistribution.reduce((acc, s) => {
          acc[s._id] = s.count;
          return acc;
        }, {}),
      },
    });
  } catch (error) {
    console.error('Analytics error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * @route   GET /api/admin/recent-invoices
 * @desc    Get recent invoices across all users (for admin audit trail)
 * @access  Private/Admin
 */
router.get('/recent-invoices', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 20;

    const invoices = await Invoice.find()
      .populate('userId', 'name email')
      .populate({
        path: 'subscriptionId',
        populate: { path: 'planId', select: 'name' },
      })
      .sort({ invoiceDate: -1 })
      .limit(limit);

    res.json({
      success: true,
      count: invoices.length,
      data: invoices,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * @route   GET /api/admin/complex-reports
 * @desc    Execute 5 complex aggregation queries for presentation
 * @access  Private/Admin
 */
router.get('/complex-reports', async (req, res) => {
  try {
    // 1. Revenue by Tier (Group by plan, calculate total revenue, subscriber count, and average revenue per user)
    const revenueByTier = await Subscription.aggregate([
      { $match: { status: 'active' } },
      {
        $lookup: {
          from: 'plans',
          localField: 'planId',
          foreignField: '_id',
          as: 'plan',
        },
      },
      { $unwind: '$plan' },
      {
        $group: {
          _id: '$plan.name',
          subscribers: { $sum: 1 },
          totalRevenue: { $sum: '$plan.price' },
          avgRevenuePerUser: { $avg: '$plan.price' },
        },
      },
      { $sort: { totalRevenue: -1 } },
    ]);

    // 2. Power Users (Users with most active sessions)
    const powerUsers = await User.aggregate([
      { $match: { role: 'user', activeSessionIds: { $exists: true, $ne: [] } } },
      {
        $project: {
          name: 1,
          email: 1,
          activeSessionsCount: { $size: '$activeSessionIds' },
        },
      },
      { $sort: { activeSessionsCount: -1 } },
      { $limit: 10 },
    ]);

    // 3. Churn Rate (Advanced: Churn by plan)
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const churnByPlan = await Subscription.aggregate([
      {
        $match: {
          $or: [
            { status: 'active' },
            { status: 'canceled', canceledAt: { $gte: thirtyDaysAgo } },
          ],
        },
      },
      {
        $lookup: {
          from: 'plans',
          localField: 'planId',
          foreignField: '_id',
          as: 'plan',
        },
      },
      { $unwind: '$plan' },
      {
        $group: {
          _id: { planName: '$plan.name', status: '$status' },
          count: { $sum: 1 },
        },
      },
    ]);

    // Format churn rate
    const churnFormatted = {};
    churnByPlan.forEach(entry => {
      const planName = entry._id.planName;
      if (!churnFormatted[planName]) churnFormatted[planName] = { active: 0, canceled: 0 };
      churnFormatted[planName][entry._id.status] = entry.count;
    });
    
    Object.keys(churnFormatted).forEach(plan => {
      const active = churnFormatted[plan].active;
      const canceled = churnFormatted[plan].canceled;
      const total = active + canceled;
      churnFormatted[plan].churnRate = total > 0 ? ((canceled / total) * 100).toFixed(2) + '%' : '0%';
    });

    // 4. Invoice Success Rate
    const invoiceSuccessRate = await Invoice.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalAmount: { $sum: '$amountPaid' }
        }
      }
    ]);
    
    let totalInvoices = 0;
    let successfulInvoices = 0;
    invoiceSuccessRate.forEach(status => {
      totalInvoices += status.count;
      if (status._id === 'paid') successfulInvoices = status.count;
    });
    
    const successRate = totalInvoices > 0 ? ((successfulInvoices / totalInvoices) * 100).toFixed(2) + '%' : '0%';

    // 5. Retention Risk (Active subscriptions ending within 7 days)
    const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const retentionRisk = await Subscription.aggregate([
      {
        $match: {
          status: 'active',
          currentPeriodEnd: { $lte: sevenDaysFromNow, $gte: new Date() }
        }
      },
      {
        $lookup: {
          from: 'users',
          localField: 'userId',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: '$user' },
      {
        $project: {
          userName: '$user.name',
          userEmail: '$user.email',
          periodEnd: '$currentPeriodEnd',
          daysRemaining: {
            $divide: [
              { $subtract: ['$currentPeriodEnd', new Date()] },
              1000 * 60 * 60 * 24
            ]
          }
        }
      },
      { $sort: { daysRemaining: 1 } }
    ]);

    res.json({
      success: true,
      data: {
        revenueByTier,
        powerUsers,
        churnByPlan: churnFormatted,
        invoiceSuccess: {
          rate: successRate,
          breakdown: invoiceSuccessRate
        },
        retentionRisk: retentionRisk.map(r => ({
          ...r,
          daysRemaining: parseFloat(r.daysRemaining.toFixed(1))
        }))
      }
    });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
