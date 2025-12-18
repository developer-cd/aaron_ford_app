import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Organization from "../models/Organization.js";
import Subscription from "../models/Subscription.js";
import UserSubscription from "../models/UserSubscription.js";
import { getCoachPlayers, checkTeamAvailability, addPlayerToTeam, getTeamByPasscode, getCoachTeamCount } from "../utils/teamHelpers.js";
import Team from "../models/Team.js";
import stripeService, { createCustomer, createCheckoutSession, createUserSubscriptionSession } from "../services/stripeService.js";
import emailService from "../services/emailService.js";

// Helper: generate tokens
const generateAccessToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: "24h" }); // Changed from 15m to 24h
};
const generateRefreshToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_REFRESH_SECRET, { expiresIn: "7d" });
};

// ✅ User Self Registration (User Signup - Requires $20/month Subscription)
export const registerUser = async (req, res) => {
  try {
    const { username, email, password } = req.body;

    // Basic validation
    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required",
      });
    }

    // Check if user already exists
    const existingUser = await User.findOne({
      $or: [
        { username },
        ...(email ? [{ email }] : [])
      ],
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "User with this username or email already exists",
      });
    }

    // Create user (no team, no organization, but will need subscription)
    const newUser = new User({
      username,
      email: email || undefined, // Email is optional for users
      password, // Will be hashed by pre-save middleware
      role: "user",
      playerType: "email", // User registered via email (not team passcode)
      // No coachId, no organizationId, no stripeCustomerId yet
    });

    await newUser.save();

    // Create Stripe customer for subscription
    let stripeCustomer;
    try {
      stripeCustomer = await createCustomer({
        email: email || `${username}@example.com`, // Use email or fallback
        name: username,
        metadata: {
          userId: newUser._id.toString(),
          userRole: 'user',
        },
      });

      // Save Stripe customer ID to user
      newUser.stripeCustomerId = stripeCustomer.id;
      await newUser.save();
    } catch (stripeError) {
      console.error('Error creating Stripe customer:', stripeError);
      // Continue even if Stripe customer creation fails - user can retry payment later
    }

    // Create Stripe checkout session for $20/month subscription
    try {
      const checkoutSession = await createUserSubscriptionSession({
        customerId: stripeCustomer?.id,
        amount: 20, // $20 per month
        userId: newUser._id.toString(),
        successUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/user-payment-success?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/register?canceled=true`,
      });

      // Return checkout URL for payment
      return res.status(201).json({
        success: true,
        message: "User account created. Please complete payment to continue.",
        requiresPayment: true,
        checkoutUrl: checkoutSession.url,
        user: {
          _id: newUser._id,
          username: newUser.username,
          email: newUser.email,
          role: newUser.role,
        },
      });
    } catch (checkoutError) {
      console.error('Error creating checkout session:', checkoutError);
      // If checkout creation fails, still return success but indicate payment needed
      return res.status(201).json({
        success: true,
        message: "User account created. Please contact support to complete payment.",
        requiresPayment: true,
        user: {
          _id: newUser._id,
          username: newUser.username,
          email: newUser.email,
          role: newUser.role,
        },
      });
    }
  } catch (error) {
    console.error("User registration error:", error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ✅ Coach Self Registration (Coach Signup)
export const registerCoach = async (req, res) => {
  try {
    const { username, email, password, organizationName, accountType } = req.body;

    // Basic validation
    if (!username || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Username, email and password are required",
      });
    }

    // Validate account type
    const normalizedAccountType = (accountType || "individual").toLowerCase().trim();
    const validAccountTypes = ["individual", "organization"];
    if (!validAccountTypes.includes(normalizedAccountType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid account type. Must be 'individual' or 'organization'",
      });
    }

    // Check if user already exists
    const existingUser = await User.findOne({
      $or: [{ email }, { username }],
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "User with this email or username already exists",
      });
    }

    // Create coach user
    const coachUser = new User({
      username,
      email,
      password, // Will be hashed by pre-save middleware
      role: "coach",
      isOrganizationOwner: true,
      playerType: "email",
    });

    await coachUser.save();

    // Create organization for this coach
    const org = new Organization({
      name: organizationName && organizationName.trim() !== "" ? organizationName.trim() : `${username}'s ${normalizedAccountType === "organization" ? "Organization" : "Team"}`,
      ownerId: coachUser._id,
      type: normalizedAccountType,
      planType: normalizedAccountType,
      hasActiveSubscription: false,
    });

    await org.save();

    // Link user to organization
    coachUser.organizationId = org._id;
    await coachUser.save();

    // ===== Stripe Plan Subscription (signup-time) =====
    // Both Individual & Organization pay $299 at signup (includes 1 team)
    const planAmount = 299; // Both pay $299 for 1-month plan (includes 1 team)
    const pricingType = normalizedAccountType; // 'individual' | 'organization'

    // Ensure Stripe customer exists for this coach
    let stripeCustomerId = coachUser.stripeCustomerId;
    if (!stripeCustomerId) {
      const customer = await createCustomer({
        email: coachUser.email,
        name: coachUser.username,
        metadata: {
          userId: coachUser._id.toString(),
          userRole: coachUser.role,
        },
      });

      stripeCustomerId = customer.id;
      coachUser.stripeCustomerId = stripeCustomerId;
      await coachUser.save();
    }

    // Create Stripe checkout session for plan subscription
    const session = await createCheckoutSession({
      customerId: stripeCustomerId,
      amount: planAmount,
      teamId: null, // plan-level, not per-team
      organizationId: org._id.toString(),
      coachId: coachUser._id.toString(),
      pricingType,
    });

    // Return checkout URL to frontend
    res.status(201).json({
      success: true,
      message: "Coach account created. Redirecting to payment...",
      checkoutUrl: session.url,
      sessionId: session.id,
    });
  } catch (error) {
    console.error("Coach registration error:", error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ✅ Register via Coach Team Link (Token-based registration)
export const registerViaToken = async (req, res) => {
  try {
    const { token, username, email, password } = req.body;
    
    // Validate required fields
    if (!token || !username || !email || !password) {
      return res.status(400).json({ 
        success: false,
        message: "Token, username, email, and password are required" 
      });
    }
    
    // Try to find team by passcode first (new structure)
    let team = await getTeamByPasscode(token);
    
    // If team found by passcode, use it
    if (team) {
      // Team found - proceed with team-based registration
    } else {
      // Fallback: Try legacy registration token (coach-based)
      const coach = await User.findOne({ 
        registrationToken: token,
        role: 'coach'
      });
      
      if (!coach) {
        return res.status(400).json({ 
          success: false,
          message: "Invalid or expired registration token/passcode" 
        });
      }
      
      // Find coach's first active team (for new structure)
      team = await Team.findOne({ 
        coachId: coach._id,
        isActive: true
      }).sort({ createdAt: 1 }); // Get first team
    }
    
    // Check team availability
    if (!team) {
      return res.status(400).json({ 
        success: false,
        message: "Team not found. Please use a valid team registration link." 
      });
    }
    
    const teamAvailability = await checkTeamAvailability(team._id);
    if (!teamAvailability.available) {
      return res.status(400).json({ 
        success: false,
        message: `Team is full. Maximum ${teamAvailability.maxSeats} members allowed.` 
      });
    }
    
    const coach = await User.findById(team.coachId);
    if (!coach) {
      return res.status(400).json({ 
        success: false,
        message: "Coach not found for this team" 
      });
    }
    
    // Check if user already exists
    const existingUser = await User.findOne({
      $or: [
        { email: email },
        { username: username }
      ]
    });
    
    if (existingUser) {
      return res.status(400).json({ 
        success: false,
        message: "User with this email or username already exists" 
      });
    }
    
    // Create new user
    const newUser = new User({
      username,
      email,
      password, // Will be hashed by pre-save middleware
      role: 'user',
      playerType: 'passcode', // Registered via team passcode
      // Keep coachId for backward compatibility
      coachId: coach._id
    });
    
    await newUser.save();
    
    // Add to team
    try {
      await addPlayerToTeam(newUser._id, team._id);
    } catch (error) {
      // If adding to team fails, user is still created with coachId
      console.error('Error adding player to team:', error);
      throw error; // Re-throw to prevent user creation without team assignment
    }
    
    // Generate tokens for auto-login
    const accessToken = generateAccessToken(newUser._id);
    const refreshToken = generateRefreshToken(newUser._id);
    
    newUser.refreshToken = refreshToken;
    await newUser.save();
    
    // Return user data without password
    const userData = {
      _id: newUser._id,
      username: newUser.username,
      email: newUser.email,
      role: newUser.role,
      coachId: newUser.coachId,
      createdAt: newUser.createdAt
    };
    
    res.status(201).json({
      success: true,
      message: "Registration successful. You have been added to the coach's team.",
      accessToken,
      refreshToken,
      user: userData
    });
    
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ 
      success: false,
      message: error.message 
    });
  }
};

// ✅ Validate Registration Token (Team Passcode)
export const validateRegistrationToken = async (req, res) => {
  try {
    const { token } = req.params;
    
    if (!token) {
      return res.status(400).json({ 
        success: false,
        message: "Token is required" 
      });
    }
    
    // Try to find team by passcode first (new structure)
    let team = await getTeamByPasscode(token);
    
    if (team) {
      // Team found by passcode
      const availability = await checkTeamAvailability(team._id);
      const coach = await User.findById(team.coachId).select('username email');
      
      res.json({
        success: true,
        valid: true,
        coach: {
          username: coach?.username || 'Unknown',
          email: coach?.email || ''
        },
        teamInfo: {
          teamName: team.name,
          currentMembers: availability.currentSeats,
          maxMembers: availability.maxSeats,
          isFull: !availability.available
        }
      });
      return;
    }
    
    // Fallback: Try legacy registration token (coach-based)
    const coach = await User.findOne({ 
      registrationToken: token,
      role: 'coach'
    }).select('username email');
    
    if (!coach) {
      return res.status(400).json({ 
        success: false,
        message: "Invalid or expired registration token/passcode",
        valid: false
      });
    }
    
    // Find coach's first active team
    team = await Team.findOne({ 
      coachId: coach._id,
      isActive: true
    }).sort({ createdAt: 1 });
    
    if (team) {
      const availability = await checkTeamAvailability(team._id);
      res.json({
        success: true,
        valid: true,
        coach: {
          username: coach.username,
          email: coach.email
        },
        teamInfo: {
          teamName: team.name,
          currentMembers: availability.currentSeats,
          maxMembers: availability.maxSeats,
          isFull: !availability.available
        }
      });
    } else {
      // Legacy fallback
      const teamMembersCount = await User.countDocuments({ 
        coachId: coach._id,
        role: 'user'
      });
      res.json({
        success: true,
        valid: true,
        coach: {
          username: coach.username,
          email: coach.email
        },
        teamInfo: {
          currentMembers: teamMembersCount,
          maxMembers: 15,
          isFull: teamMembersCount >= 15
        }
      });
    }
    
  } catch (error) {
    console.error('Token validation error:', error);
    res.status(500).json({ 
      success: false,
      message: error.message 
    });
  }
};

// ✅ Login
export const login = async (req, res) => {
  try {
    const { email, username, password } = req.body;
    const loginIdentifier = email || username;
    console.log('Login attempt:', { loginIdentifier, passwordLength: password?.length });
    
    if (!loginIdentifier || !password) {
      return res.status(400).json({ message: "Email/Username and password are required" });
    }
    
    // Try to find user by email or username
    const user = await User.findOne({
      $or: [
        ...(email ? [{ email }] : []),
        ...(username ? [{ username }] : [])
      ]
    });
    console.log('User found:', { exists: !!user, userId: user?._id, role: user?.role });
    
    if (!user) {
      console.log('User not found for:', loginIdentifier);
      return res.status(400).json({ message: "Invalid credentials" });
    }

    console.log('Comparing password...');
    const isMatch = await bcrypt.compare(password, user.password);
    console.log('Password match:', isMatch);
    
    if (!isMatch) {
      console.log('Password mismatch for user:', user.username);
      return res.status(400).json({ message: "Invalid credentials" });
    }

    // Check subscription status for free users (not token-based)
    if (user.role === 'user' && user.playerType === 'email' && !user.coachId) {
      // Free user (registered without coach link) - needs subscription
      const activeUserSubscription = await UserSubscription.findOne({
        userId: user._id,
        isActive: true,
        status: 'active',
        endDate: { $gt: new Date() }, // Not expired
      });

      if (!activeUserSubscription) {
        // Subscription expired or doesn't exist
        // Check if user has stripe customer ID
        if (!user.stripeCustomerId) {
          // Create Stripe customer if doesn't exist
          try {
            const stripeCustomer = await createCustomer({
              email: user.email || `${user.username}@example.com`,
              name: user.username,
              metadata: {
                userId: user._id.toString(),
                userRole: 'user',
              },
            });
            user.stripeCustomerId = stripeCustomer.id;
            await user.save();
          } catch (stripeError) {
            console.error('Error creating Stripe customer:', stripeError);
          }
        }

        // Create renewal checkout session
        if (user.stripeCustomerId) {
          try {
            const renewalSession = await createUserSubscriptionSession({
              customerId: user.stripeCustomerId,
              amount: 20, // $20 per month
              userId: user._id.toString(),
              successUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/user-payment-success?session_id={CHECKOUT_SESSION_ID}&renewal=true`,
              cancelUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?subscription_expired=true`,
            });

            return res.status(402).json({
              success: false,
              message: "Your subscription has expired. Please renew to continue.",
              requiresPayment: true,
              subscriptionExpired: true,
              checkoutUrl: renewalSession.url,
              sessionId: renewalSession.id,
            });
          } catch (error) {
            console.error('Error creating user renewal session:', error);
            return res.status(500).json({
              success: false,
              message: "Subscription expired. Error creating payment session. Please contact support.",
              requiresPayment: true,
              subscriptionExpired: true,
            });
          }
        } else {
          return res.status(402).json({
            success: false,
            message: "Subscription expired. Please contact support.",
            requiresPayment: true,
            subscriptionExpired: true,
          });
        }
      }
    }

    // Check subscription status for coaches
    if (user.role === 'coach') {
      if (user.organizationId) {
        const activeSubscription = await Subscription.findOne({
          coachId: user._id,
          organizationId: user.organizationId,
          isActive: true,
          status: 'active',
          endDate: { $gt: new Date() }, // Not expired
        });

        if (!activeSubscription) {
          // Subscription expired or doesn't exist
          // Check if coach has stripe customer ID
          if (!user.stripeCustomerId) {
            return res.status(402).json({
              success: false,
              message: "Subscription expired. Please contact support.",
              requiresPayment: true,
              subscriptionExpired: true,
            });
          }

          // Get team count to calculate renewal amount
          const teamCount = await getCoachTeamCount(user._id);
          const org = await Organization.findById(user.organizationId);
          const pricingType = org?.planType || org?.type || 'individual';
          
          // Calculate renewal amount
          let renewalAmount = 299; // Default first month
          if (pricingType === 'organization' && teamCount > 1) {
            renewalAmount = 249 * teamCount; // $249 per team
          }

          // Create renewal checkout session
          try {
            const renewalSession = await createCheckoutSession({
              customerId: user.stripeCustomerId,
              amount: renewalAmount,
              teamId: null,
              organizationId: user.organizationId.toString(),
              coachId: user._id.toString(),
              pricingType: pricingType,
              paymentType: 'renewal',
              successUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/coach-payment-success?session_id={CHECKOUT_SESSION_ID}&renewal=true`,
              cancelUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?subscription_expired=true`,
            });

            return res.status(402).json({
              success: false,
              message: "Your subscription has expired. Please renew to continue.",
              requiresPayment: true,
              subscriptionExpired: true,
              checkoutUrl: renewalSession.url,
              sessionId: renewalSession.id,
            });
          } catch (error) {
            console.error('Error creating renewal session:', error);
            return res.status(500).json({
              success: false,
              message: "Subscription expired. Error creating payment session. Please contact support.",
              requiresPayment: true,
              subscriptionExpired: true,
            });
          }
        }
      } else {
        // Coach without organization - shouldn't happen but handle it
        return res.status(400).json({
          success: false,
          message: "Organization not found. Please contact support.",
        });
      }
    }

    const accessToken = generateAccessToken(user._id);
    const refreshToken = generateRefreshToken(user._id);

    user.refreshToken = refreshToken;
    user.lastLogin = new Date();
    await user.save();

    console.log('Login successful for user:', user.username);
    res.json({ accessToken, refreshToken, user });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: error.message });
  }
};

// ✅ Refresh Token
export const refresh = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(401).json({ message: "No refresh token provided" });

    const user = await User.findOne({ refreshToken });
    if (!user) return res.status(403).json({ message: "Invalid refresh token" });

    jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET, (err, decoded) => {
      if (err) return res.status(403).json({ message: "Invalid refresh token" });

      const accessToken = generateAccessToken(decoded.id);
      res.json({ accessToken });
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ✅ Logout
export const logout = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    const user = await User.findOne({ refreshToken });
    if (!user) return res.status(400).json({ message: "Invalid request" });

    user.refreshToken = null;
    await user.save();

    res.json({ message: "Logged out successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ✅ Forgot Password
export const forgotPassword = async (req, res) => {
  try {
    const { email, username } = req.body;
    const identifier = email || username;
    
    if (!identifier) {
      return res.status(400).json({ message: "Email or username is required" });
    }

    // Try to find user by email or username
    const user = await User.findOne({
      $or: [
        ...(email ? [{ email }] : []),
        ...(username ? [{ username }] : [])
      ]
    });

    if (!user) {
      // Don't reveal if user exists or not (security best practice)
      return res.json({ 
        message: "If an account exists with that email/username, a password reset link has been sent."
      });
    }

    // Check if user has email (required for password reset)
    if (!user.email) {
      return res.status(400).json({ 
        message: "Cannot reset password. Email address not found for this account. Please contact support."
      });
    }

    const resetToken = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "10m" });

    user.resetPasswordToken = resetToken;
    user.resetPasswordExpire = Date.now() + 10 * 60 * 1000; // 10 minutes
    await user.save();

    // Send password reset email
    try {
      await emailService.sendPasswordResetEmail(
        user.email,
        resetToken,
        user.username
      );
      
      res.json({ 
        message: "Password reset link has been sent to your email address."
      });
    } catch (emailError) {
      console.error('Email sending failed:', emailError);
      // Still return success to user (security best practice)
      // But log the error for admin
      res.json({ 
        message: "Password reset link has been sent to your email address.",
        // Include token in development only if email fails
        ...(process.env.NODE_ENV === 'development' && { resetToken })
      });
    }
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ message: error.message });
  }
};

// ✅ Reset Password
export const resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || !newPassword) {
      return res.status(400).json({ message: "Token and new password are required" });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters long" });
    }

    const user = await User.findOne({
      resetPasswordToken: token,
      resetPasswordExpire: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({ message: "Invalid or expired token" });
    }

    // Set password directly - pre-save middleware will hash it automatically
    user.password = newPassword;
    user.resetPasswordToken = null;
    user.resetPasswordExpire = null;

    // Save will trigger pre-save middleware to hash the password
    await user.save();

    res.json({ message: "Password reset successfully" });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ message: error.message });
  }
};
