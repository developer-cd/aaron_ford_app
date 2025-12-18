import UserSubscription from "../models/UserSubscription.js";

/**
 * Middleware to check if user has active subscription
 * Only applies to free users (not token-based/coach-linked users)
 */
export const userSubscriptionRequired = async (req, res, next) => {
  try {
    // Only check subscription for regular users (not coaches, admins, or token-based users)
    if (req.user && req.user.role === 'user') {
      // Token-based users (registered via coach link) don't need subscription
      if (req.user.playerType === 'passcode' || req.user.coachId) {
        // User is part of a team - no subscription required
        return next();
      }

      // Free user - check subscription
      const activeSubscription = await UserSubscription.findOne({
        userId: req.user._id,
        isActive: true,
        status: 'active',
        endDate: { $gt: new Date() }, // Not expired
      });

      if (!activeSubscription) {
        return res.status(402).json({
          success: false,
          message: "Your subscription has expired. Please renew to continue.",
          requiresPayment: true,
          subscriptionExpired: true,
        });
      }
    }

    // Coaches, admins, and token-based users can proceed
    next();
  } catch (error) {
    console.error('User subscription middleware error:', error);
    res.status(500).json({
      success: false,
      message: "Error checking subscription status",
    });
  }
};

