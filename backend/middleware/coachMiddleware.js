import Subscription from "../models/Subscription.js";

export const coachOnly = async (req, res, next) => {
  if (req.user && (req.user.role === "coach" || req.user.role === "admin")) {
    // For coaches (not admins), check subscription status
    if (req.user.role === "coach" && req.user.organizationId) {
      const activeSubscription = await Subscription.findOne({
        coachId: req.user._id,
        organizationId: req.user.organizationId,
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
    next();
  } else {
    res.status(403).json({ message: "Access denied: Coaches only" });
  }
};




