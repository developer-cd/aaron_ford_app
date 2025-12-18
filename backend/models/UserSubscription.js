import mongoose from "mongoose";

const userSubscriptionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true // One subscription per user
  },
  stripeCustomerId: {
    type: String,
    required: true,
    trim: true
  },
  stripeSubscriptionId: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  amount: {
    type: Number,
    required: true,
    min: 0,
    default: 20 // $20 per month
  },
  status: {
    type: String,
    enum: ['active', 'past_due', 'canceled', 'unpaid', 'trialing'],
    default: 'active'
  },
  startDate: {
    type: Date,
    required: true,
    default: Date.now
  },
  endDate: {
    type: Date,
    required: true
  },
  billingCycle: {
    type: String,
    enum: ['monthly'],
    default: 'monthly'
  },
  isActive: {
    type: Boolean,
    default: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

// Indexes for faster queries
userSubscriptionSchema.index({ userId: 1 });
userSubscriptionSchema.index({ stripeCustomerId: 1 });
userSubscriptionSchema.index({ status: 1 });
userSubscriptionSchema.index({ endDate: 1 });

// Update the updatedAt field before saving
userSubscriptionSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

// Virtual to check if subscription is expired
userSubscriptionSchema.virtual('isExpired').get(function() {
  return new Date() > this.endDate;
});

// Virtual to check if subscription is active
userSubscriptionSchema.virtual('isActiveSubscription').get(function() {
  return this.status === 'active' && !this.isExpired && this.isActive;
});

export default mongoose.model('UserSubscription', userSubscriptionSchema);

