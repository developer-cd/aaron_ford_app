/**
 * Stripe Routes
 * Handles Stripe webhooks and payment operations
 */

import express from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { coachOnly } from '../middleware/coachMiddleware.js';
import stripeService, { stripe } from '../services/stripeService.js';
import Subscription from '../models/Subscription.js';
import UserSubscription from '../models/UserSubscription.js';
import Team from '../models/Team.js';
import Organization from '../models/Organization.js';
import User from '../models/User.js';
import { getCoachTeamCount } from '../utils/teamHelpers.js';

const router = express.Router();

// Stripe webhook endpoint (must be before body parser middleware)
// This endpoint receives events from Stripe
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];

  try {
    // Verify webhook signature
    const event = stripeService.verifyWebhookSignature(req.body, sig);

    console.log('Stripe webhook received:', event.type);

    // Handle different event types
    switch (event.type) {
      case 'checkout.session.completed':
        await handleCheckoutCompleted(event.data.object);
        break;

      case 'customer.subscription.created':
        await handleSubscriptionCreated(event.data.object);
        break;

      case 'customer.subscription.updated':
        await handleSubscriptionUpdated(event.data.object);
        break;

      case 'customer.subscription.deleted':
        await handleSubscriptionDeleted(event.data.object);
        break;

      case 'invoice.payment_succeeded':
        await handlePaymentSucceeded(event.data.object);
        break;

      case 'invoice.payment_failed':
        await handlePaymentFailed(event.data.object);
        break;

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    // Return 200 to acknowledge receipt
    res.json({ received: true });
  } catch (error) {
    console.error('Webhook error:', error.message);
    res.status(400).send(`Webhook Error: ${error.message}`);
  }
});

/**
 * Handle checkout session completed
 */
async function handleCheckoutCompleted(session) {
  try {
    const { organizationId, coachId, pricingType, paymentType, teamName, userId } = session.metadata || {};
    const isRenewal = paymentType === 'renewal';

    // Handle user subscription (free users)
    if (paymentType === 'user_subscription' && userId) {
      await handleUserSubscriptionCheckout(session, userId);
      return;
    }

    // Handle plan upgrade (individual to organization)
    if (paymentType === 'upgrade' && organizationId && coachId) {
      // Update organization plan type to organization
      const org = await Organization.findById(organizationId);
      if (org) {
        org.planType = 'organization';
        org.type = 'organization';
        await org.save();
      }
      // Continue with normal subscription creation/update
    }

    if (!organizationId || !coachId) {
      console.error('Missing organizationId/coachId in checkout session:', session.id);
      return;
    }

    // Handle one-time payment for additional team (Organization only)
    if (paymentType === 'additional_team' && session.payment_status === 'paid') {
      await handleAdditionalTeamPayment(session, organizationId, coachId, teamName);
      return;
    }

    // Handle signup payment (subscription)
    const subscriptionId = session.subscription;
    if (!subscriptionId) {
      console.error('No subscription ID in checkout session:', session.id);
      return;
    }

    const subscription = await stripeService.getSubscription(subscriptionId);

    // Deactivate previous active subscriptions for this coach+organization
    await Subscription.updateMany(
      { coachId, organizationId, isActive: true },
      { $set: { isActive: false, status: 'canceled' } }
    );

    // Create or update plan-level subscription
    let subRecord = await Subscription.findOne({ stripeSubscriptionId: subscriptionId });
    if (!subRecord) {
      subRecord = new Subscription({
        teamId: null,
        organizationId,
        coachId,
        stripeCustomerId: session.customer,
        stripeSubscriptionId: subscriptionId,
        amount: subscription.items.data[0].price.unit_amount / 100,
        pricingType: pricingType || 'individual',
        status: subscription.status,
        startDate: new Date(subscription.current_period_start * 1000),
        endDate: new Date(subscription.current_period_end * 1000),
        isActive: subscription.status === 'active',
        isFirstMonth: true, // First month is $299
      });
    } else {
      subRecord.status = subscription.status;
      subRecord.endDate = new Date(subscription.current_period_end * 1000);
      subRecord.amount = subscription.items.data[0].price.unit_amount / 100;
      // Update pricingType if upgrade happened
      subRecord.pricingType = pricingType || subRecord.pricingType;
      subRecord.isActive = subscription.status === 'active';
    }
    await subRecord.save();
    
    // If upgrade, deactivate old individual subscription
    if (paymentType === 'upgrade') {
      await Subscription.updateMany(
        { 
          coachId, 
          organizationId, 
          isActive: true,
          pricingType: 'individual',
          stripeSubscriptionId: { $ne: subscriptionId } // Not the current one
        },
        { $set: { isActive: false, status: 'canceled' } }
      );
    }

    // Update organization plan flags
    const org = await Organization.findById(organizationId);
    if (org) {
      org.planType = pricingType || org.planType || 'individual';
      org.hasActiveSubscription = subscription.status === 'active';
      await org.save();
    }

    // Sync all teams under this organization for this coach
    const teamFilter = { organizationId, coachId };
    const update =
      subscription.status === 'active'
        ? {
            subscriptionStatus: 'active',
            subscriptionEndDate: new Date(subscription.current_period_end * 1000),
          }
        : subscription.status === 'canceled' || subscription.status === 'unpaid'
        ? {
            subscriptionStatus: subscription.status === 'canceled' ? 'cancelled' : 'expired',
          }
        : null;

    if (update) {
      await Team.updateMany(teamFilter, { $set: update });
    }

    // Note: First team will be created manually by coach from dashboard
    // No auto-creation - coach creates team with custom name

    console.log('Checkout completed for organization plan:', organizationId);
  } catch (error) {
    console.error('Error handling checkout completed:', error);
  }
}

/**
 * Handle user subscription checkout (free users - $20/month)
 */
async function handleUserSubscriptionCheckout(session, userId) {
  try {
    const subscriptionId = session.subscription;
    if (!subscriptionId) {
      console.error('No subscription ID in user checkout session:', session.id);
      return;
    }

    const subscription = await stripeService.getSubscription(subscriptionId);

    // Deactivate previous active subscriptions for this user
    await UserSubscription.updateMany(
      { userId, isActive: true },
      { $set: { isActive: false, status: 'canceled' } }
    );

    // Create or update user subscription
    let userSubRecord = await UserSubscription.findOne({ stripeSubscriptionId: subscriptionId });
    if (!userSubRecord) {
      userSubRecord = new UserSubscription({
        userId,
        stripeCustomerId: session.customer,
        stripeSubscriptionId: subscriptionId,
        amount: subscription.items.data[0].price.unit_amount / 100, // Convert from cents
        status: subscription.status,
        startDate: new Date(subscription.current_period_start * 1000),
        endDate: new Date(subscription.current_period_end * 1000),
        isActive: subscription.status === 'active',
      });
    } else {
      userSubRecord.status = subscription.status;
      userSubRecord.endDate = new Date(subscription.current_period_end * 1000);
      userSubRecord.amount = subscription.items.data[0].price.unit_amount / 100;
      userSubRecord.isActive = subscription.status === 'active';
    }
    await userSubRecord.save();

    console.log('User subscription checkout completed for user:', userId);
  } catch (error) {
    console.error('Error handling user subscription checkout:', error);
  }
}

/**
 * Handle additional team payment (one-time $249 payment)
 */
async function handleAdditionalTeamPayment(session, organizationId, coachId, teamName) {
  try {
    const org = await Organization.findById(organizationId);
    if (!org) {
      console.error('Organization not found:', organizationId);
      return;
    }

    // Get active subscription to inherit end date
    const activeSubscription = await Subscription.findOne({
      organizationId,
      coachId,
      isActive: true,
      status: 'active',
    });

    if (!activeSubscription) {
      console.error('No active subscription found for additional team');
      return;
    }

    // Create the additional team
    const newTeam = new Team({
      name: teamName || `Team ${Date.now()}`,
      organizationId,
      coachId,
      maxSeats: 20,
      currentSeats: 0,
      subscriptionStatus: 'active',
      subscriptionEndDate: activeSubscription.endDate,
      pricingType: org.planType || 'organization',
      paymentType: 'paid', // Mark as paid separately
    });

    await newTeam.save();

    console.log('Additional team created after payment:', newTeam._id);
  } catch (error) {
    console.error('Error handling additional team payment:', error);
  }
}


/**
 * Handle subscription created
 */
async function handleSubscriptionCreated(subscription) {
  try {
    const { organizationId, coachId, pricingType, userId, paymentType } = subscription.metadata || {};

    // Handle user subscription
    if (paymentType === 'user_subscription' && userId) {
      const userSubRecord = await UserSubscription.findOne({ stripeSubscriptionId: subscription.id });
      if (!userSubRecord) {
        // Create user subscription record if it doesn't exist
        const user = await User.findById(userId);
        if (user && user.stripeCustomerId) {
          const newUserSub = new UserSubscription({
            userId,
            stripeCustomerId: user.stripeCustomerId,
            stripeSubscriptionId: subscription.id,
            amount: subscription.items.data[0].price.unit_amount / 100,
            status: subscription.status,
            startDate: new Date(subscription.current_period_start * 1000),
            endDate: new Date(subscription.current_period_end * 1000),
            isActive: subscription.status === 'active',
          });
          await newUserSub.save();
          console.log('User subscription created:', userId);
        }
      }
      return;
    }

    if (!organizationId || !coachId) {
      console.error('Missing organizationId/coachId in subscription metadata');
      return;
    }

    const org = await Organization.findById(organizationId);
    if (org) {
      org.planType = pricingType || org.planType || 'individual';
      org.hasActiveSubscription = true;
      await org.save();
    }

    await Team.updateMany(
      { organizationId, coachId },
      {
        $set: {
          subscriptionStatus: 'active',
          subscriptionEndDate: new Date(subscription.current_period_end * 1000),
        },
      }
    );

    console.log('Subscription created for organization:', organizationId);
  } catch (error) {
    console.error('Error handling subscription created:', error);
  }
}

/**
 * Handle subscription updated
 */
async function handleSubscriptionUpdated(subscription) {
  try {
    const { paymentType, userId } = subscription.metadata || {};

    // Handle user subscription
    if (paymentType === 'user_subscription' && userId) {
      const userSubRecord = await UserSubscription.findOne({
        stripeSubscriptionId: subscription.id,
      });

      if (userSubRecord) {
        userSubRecord.status = subscription.status;
        userSubRecord.endDate = new Date(subscription.current_period_end * 1000);
        userSubRecord.isActive = subscription.status === 'active';
        await userSubRecord.save();
        console.log('User subscription updated:', userId);
      }
      return;
    }

    const subscriptionRecord = await Subscription.findOne({
      stripeSubscriptionId: subscription.id,
    });

    if (subscriptionRecord) {
      subscriptionRecord.status = subscription.status;
      subscriptionRecord.endDate = new Date(subscription.current_period_end * 1000);
      subscriptionRecord.isActive = subscription.status === 'active';
      await subscriptionRecord.save();

      const { organizationId, coachId } = subscriptionRecord;
      const org = await Organization.findById(organizationId);
      if (org) {
        org.hasActiveSubscription = subscription.status === 'active';
        await org.save();
      }

      const teamFilter = { organizationId, coachId };
      if (subscription.status === 'active') {
        await Team.updateMany(teamFilter, {
          $set: {
            subscriptionStatus: 'active',
            subscriptionEndDate: new Date(subscription.current_period_end * 1000),
          },
        });
      } else if (subscription.status === 'canceled' || subscription.status === 'unpaid') {
        await Team.updateMany(teamFilter, {
          $set: {
            subscriptionStatus: subscription.status === 'canceled' ? 'cancelled' : 'expired',
          },
        });
      }
    }

    console.log('Subscription updated (plan-level):', subscription.id);
  } catch (error) {
    console.error('Error handling subscription updated:', error);
  }
}

/**
 * Handle subscription deleted
 */
async function handleSubscriptionDeleted(subscription) {
  try {
    const { paymentType, userId } = subscription.metadata || {};

    // Handle user subscription
    if (paymentType === 'user_subscription' && userId) {
      const userSubRecord = await UserSubscription.findOne({
        stripeSubscriptionId: subscription.id,
      });

      if (userSubRecord) {
        userSubRecord.status = 'canceled';
        userSubRecord.isActive = false;
        await userSubRecord.save();
        console.log('User subscription deleted:', userId);
      }
      return;
    }

    const subscriptionRecord = await Subscription.findOne({
      stripeSubscriptionId: subscription.id,
    });

    if (subscriptionRecord) {
      subscriptionRecord.status = 'canceled';
      subscriptionRecord.isActive = false;
      await subscriptionRecord.save();

      const { organizationId, coachId } = subscriptionRecord;
      const org = await Organization.findById(organizationId);
      if (org) {
        org.hasActiveSubscription = false;
        await org.save();
      }

      await Team.updateMany(
        { organizationId, coachId },
        {
          $set: {
            subscriptionStatus: 'cancelled',
          },
        }
      );
    }

    console.log('Subscription deleted (plan-level):', subscription.id);
  } catch (error) {
    console.error('Error handling subscription deleted:', error);
  }
}

/**
 * Handle payment succeeded
 * This is called when subscription renews (monthly)
 */
async function handlePaymentSucceeded(invoice) {
  try {
    const subscriptionId = invoice.subscription;
    if (!subscriptionId) return;

    // Check if this is a user subscription
    const subscription = await stripeService.getSubscription(subscriptionId);
    const { paymentType, userId } = subscription.metadata || {};

    if (paymentType === 'user_subscription' && userId) {
      // Handle user subscription renewal
      const userSubRecord = await UserSubscription.findOne({
        stripeSubscriptionId: subscriptionId,
      });

      if (userSubRecord) {
        userSubRecord.endDate = new Date(subscription.current_period_end * 1000);
        userSubRecord.status = 'active';
        userSubRecord.isActive = true;
        await userSubRecord.save();
        console.log('User subscription payment succeeded:', userId);
      } else {
        console.log('User subscription record not found for:', subscriptionId);
      }
      return;
    }

    const subscriptionRecord = await Subscription.findOne({
      stripeSubscriptionId: subscriptionId,
    });

    if (!subscriptionRecord) {
      console.log('Subscription record not found for:', subscriptionId);
      return;
    }

    subscriptionRecord.endDate = new Date(subscription.current_period_end * 1000);
    subscriptionRecord.status = 'active';
    subscriptionRecord.isActive = true;

    const { organizationId, coachId, pricingType, isFirstMonth } = subscriptionRecord;

    // Apply discount logic: From 2nd month onwards, if organization has > 1 team, charge $249 per team
    // When isFirstMonth is true and payment succeeds, this means we're entering 2nd month
    if (pricingType === 'organization') {
      const teamCount = await getCoachTeamCount(coachId);
      
      // If this is the first renewal (2nd month) OR if teams > 1, apply discount pricing
      if (isFirstMonth || teamCount > 1) {
        if (teamCount > 1) {
          const newAmount = 249 * teamCount; // $249 per team
          
          // Only update if amount has changed
          if (subscriptionRecord.amount !== newAmount) {
            console.log(`Updating subscription amount: $${subscriptionRecord.amount} -> $${newAmount} (${teamCount} teams)`);
            
            // Get current subscription item
            const subscriptionItem = subscription.items.data[0];
            if (!subscriptionItem) {
              console.error('No subscription item found');
            } else {
              // Create new price with updated amount
              const newPrice = await stripe.prices.create({
                currency: 'usd',
                unit_amount: Math.round(newAmount * 100), // Convert to cents
                recurring: {
                  interval: 'month',
                  interval_count: 1,
                },
                product_data: {
                  name: `Baseball Team Subscription - Organization`,
                  description: `Monthly subscription (${teamCount} teams) - $${newAmount}`,
                },
              });

              // Update subscription with new price (applies from next billing cycle)
              await stripe.subscriptions.update(subscriptionId, {
                items: [{
                  id: subscriptionItem.id,
                  price: newPrice.id,
                }],
                proration_behavior: 'none', // Don't prorate, apply from next billing cycle
              });

              subscriptionRecord.amount = newAmount;
              console.log(`Subscription updated to $${newAmount} for ${teamCount} teams`);
            }
          }
        } else if (teamCount === 1 && isFirstMonth) {
          // Still 1 team, keep at $299 for now (will update when team is added)
          console.log('Organization has 1 team, keeping current pricing');
        }
      }
    }

    // Mark as not first month after first payment succeeds
    if (isFirstMonth) {
      subscriptionRecord.isFirstMonth = false;
    }

    await subscriptionRecord.save();

    const org = await Organization.findById(organizationId);
    if (org) {
      org.hasActiveSubscription = true;
      await org.save();
    }

    await Team.updateMany(
      { organizationId, coachId },
      {
        $set: {
          subscriptionStatus: 'active',
          subscriptionEndDate: new Date(subscription.current_period_end * 1000),
        },
      }
    );

    console.log('Payment succeeded for subscription (plan-level):', subscriptionId);
  } catch (error) {
    console.error('Error handling payment succeeded:', error);
  }
}

/**
 * Handle payment failed
 */
async function handlePaymentFailed(invoice) {
  try {
    const subscriptionId = invoice.subscription;
    if (!subscriptionId) return;

    const subscriptionRecord = await Subscription.findOne({
      stripeSubscriptionId: subscriptionId,
    });

    if (subscriptionRecord) {
      subscriptionRecord.status = 'past_due';
      subscriptionRecord.isActive = false;
      await subscriptionRecord.save();

      const { organizationId, coachId } = subscriptionRecord;
      await Team.updateMany(
        { organizationId, coachId },
        {
          $set: {
            subscriptionStatus: 'expired',
          },
        }
      );
    }

    console.log('Payment failed for subscription (plan-level):', subscriptionId);
  } catch (error) {
    console.error('Error handling payment failed:', error);
  }
}

// Get Stripe publishable key (public endpoint)
router.get('/publishable-key', (req, res) => {
  try {
    const publishableKey = stripeService.getPublishableKey();
    res.json({
      success: true,
      publishableKey: publishableKey,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error retrieving publishable key',
      error: error.message,
    });
  }
});

export default router;

