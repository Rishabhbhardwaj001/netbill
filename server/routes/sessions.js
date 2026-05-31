const express = require('express');
const crypto = require('crypto');
const User = require('../models/User');
const Subscription = require('../models/Subscription');
const Plan = require('../models/Plan');
const { protect } = require('../middleware/auth');

const router = express.Router();

/**
 * @route   POST /api/sessions/start
 * @desc    Start a new streaming session (register a screen).
 *          Uses atomic MongoDB operation to prevent race conditions
 *          that could bypass the maxScreens limit.
 * @access  Private
 */
router.post('/start', protect, async (req, res) => {
  try {
    // 1. Get the user's active subscription with plan details
    const subscription = await Subscription.findOne({
      userId: req.user._id,
      status: 'active',
    }).populate('planId');

    if (!subscription) {
      return res.status(403).json({
        success: false,
        message: 'No active subscription — cannot start a session',
      });
    }

    // 2. Check billing period is still valid
    if (new Date() > new Date(subscription.currentPeriodEnd)) {
      return res.status(403).json({
        success: false,
        message: 'Subscription period has expired',
      });
    }

    const maxScreens = subscription.planId.maxScreens;
    const sessionId = crypto.randomUUID();

    // 3. Atomic operation: push the new session ONLY if under the limit
    //    This prevents race conditions where two rapid requests both
    //    pass the check before either writes.
    const result = await User.findOneAndUpdate(
      {
        _id: req.user._id,
        $expr: { $lt: [{ $size: '$activeSessionIds' }, maxScreens] },
      },
      {
        $push: { activeSessionIds: sessionId },
      },
      { new: true }
    );

    if (!result) {
      // The atomic condition failed — screen limit reached
      const user = await User.findById(req.user._id);
      return res.status(429).json({
        success: false,
        message: `Screen limit reached (${user.activeSessionIds.length}/${maxScreens})`,
        data: {
          maxScreens,
          activeSessions: user.activeSessionIds.length,
          sessionIds: user.activeSessionIds,
        },
      });
    }

    res.status(201).json({
      success: true,
      message: 'Session started',
      data: {
        sessionId,
        activeSessions: result.activeSessionIds.length,
        maxScreens,
      },
    });
  } catch (error) {
    console.error('Session start error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * @route   POST /api/sessions/stop
 * @desc    Stop a streaming session (release a screen slot)
 * @access  Private
 */
router.post('/stop', protect, async (req, res) => {
  try {
    const { sessionId } = req.body;

    if (!sessionId) {
      return res.status(400).json({
        success: false,
        message: 'sessionId is required',
      });
    }

    // Atomic pull — remove the session from the array
    const user = await User.findOneAndUpdate(
      { _id: req.user._id },
      { $pull: { activeSessionIds: sessionId } },
      { new: true }
    );

    res.json({
      success: true,
      message: 'Session stopped',
      data: {
        activeSessions: user.activeSessionIds.length,
      },
    });
  } catch (error) {
    console.error('Session stop error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * @route   POST /api/sessions/kick
 * @desc    Force-remove a session from another device to free up a screen slot.
 *          The user can then start a new session in the freed slot.
 * @access  Private
 */
router.post('/kick', protect, async (req, res) => {
  try {
    const { sessionId } = req.body;

    if (!sessionId) {
      return res.status(400).json({
        success: false,
        message: 'sessionId is required',
      });
    }

    // Verify the session belongs to this user
    const user = await User.findById(req.user._id);
    if (!user.activeSessionIds.includes(sessionId)) {
      return res.status(404).json({
        success: false,
        message: 'Session not found in your active sessions',
      });
    }

    // Remove the session
    const updated = await User.findOneAndUpdate(
      { _id: req.user._id },
      { $pull: { activeSessionIds: sessionId } },
      { new: true }
    );

    res.json({
      success: true,
      message: 'Session kicked — slot freed',
      data: {
        kickedSessionId: sessionId,
        activeSessions: updated.activeSessionIds.length,
      },
    });
  } catch (error) {
    console.error('Session kick error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * @route   GET /api/sessions/active
 * @desc    Get all active sessions for the current user
 * @access  Private
 */
router.get('/active', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);

    // Get max screens from active subscription
    let maxScreens = 1;
    const subscription = await Subscription.findOne({
      userId: req.user._id,
      status: 'active',
    }).populate('planId');

    if (subscription?.planId) {
      maxScreens = subscription.planId.maxScreens;
    }

    res.json({
      success: true,
      data: {
        sessionIds: user.activeSessionIds,
        activeSessions: user.activeSessionIds.length,
        maxScreens,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
