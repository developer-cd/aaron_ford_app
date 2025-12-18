import express from 'express';
import User from '../models/User.js';
import FieldPosition from '../models/FieldPosition.js';
import Scenario from '../models/Scenario.js';
import Team from '../models/Team.js';
import Subscription from '../models/Subscription.js';
import Organization from '../models/Organization.js';
import PlayerTeam from '../models/PlayerTeam.js';
import { protect } from '../middleware/authMiddleware.js';
import { adminOnly } from '../middleware/adminMiddleware.js';
import { generateRegistrationToken, generateRegistrationLink } from '../utils/tokenGenerator.js';
import { getCoachPlayers } from '../utils/teamHelpers.js';

const router = express.Router();

// Test endpoint to check database connection
router.get('/test-db', async (req, res) => {
  try {
    const userCount = await User.countDocuments();
    const users = await User.find().select('username email role').limit(5);
    
    res.json({
      success: true,
      message: 'Database connection working',
      userCount,
      users
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Database error',
      error: error.message
    });
  }
});

// Get admin dashboard statistics
router.get('/stats', protect, adminOnly, async (req, res) => {
  try {
    // Get total users count
    const totalUsers = await User.countDocuments();
    
    // Get users by role
    const usersByRole = await User.aggregate([
      {
        $group: {
          _id: '$role',
          count: { $sum: 1 }
        }
      }
    ]);
    
    // Get active users (logged in within last 24 hours)
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const activeUsers = await User.countDocuments({
      lastLogin: { $gte: oneDayAgo }
    });
    
    // Get total sessions (field positions created)
    const totalSessions = await FieldPosition.countDocuments();
    
    // Get sessions this week
    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const sessionsThisWeek = await FieldPosition.countDocuments({
      createdAt: { $gte: oneWeekAgo }
    });
    
    // Get scenarios count from Scenario model (not FieldPosition)
    const scenariosCount = await Scenario.countDocuments({ isActive: true });
    
    // Get recent activity (last 10 activities)
    const recentActivity = await FieldPosition.find()
      .sort({ createdAt: -1 })
      .limit(10)
      .populate('createdBy', 'username email')
      .select('scenario createdAt createdBy')
      .lean();
    
    // Format recent activity
    const formattedActivity = recentActivity.map(activity => ({
      type: 'Position Set',
      description: `Positions set for "${activity.scenario}"`,
      user: activity.createdBy ? activity.createdBy.username : 'Unknown',
      timestamp: activity.createdAt,
      timeAgo: getTimeAgo(activity.createdAt)
    }));
    
    // Get user registration stats for the last 30 days
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const newUsersThisMonth = await User.countDocuments({
      createdAt: { $gte: thirtyDaysAgo }
    });
    
    // Get most active scenarios
    const popularScenarios = await FieldPosition.aggregate([
      {
        $group: {
          _id: '$scenario',
          count: { $sum: 1 }
        }
      },
      {
        $sort: { count: -1 }
      },
      {
        $limit: 5
      }
    ]);

    // ===== Billing & Coach Subscription Stats =====
    // Total coaches
    const totalCoaches = await User.countDocuments({ role: 'coach' });

    // Active subscriptions (from Subscription model)
    const activeSubscriptions = await Subscription.countDocuments({
      status: 'active',
      isActive: true,
    });

    // Distinct paying coaches (with at least one active subscription)
    const payingCoachIds = await Subscription.distinct('coachId', {
      status: 'active',
      isActive: true,
    });
    const payingCoaches = payingCoachIds.length;

    // Active teams (with active subscription)
    const activeTeams = await Team.countDocuments({
      subscriptionStatus: 'active',
      isActive: true,
    });

    // Total revenue (sum of all active subscription amounts)
    const revenueAgg = await Subscription.aggregate([
      {
        $match: {
          status: 'active',
          isActive: true,
        },
      },
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$amount' },
        },
      },
    ]);

    const totalRevenue = revenueAgg.length > 0 ? revenueAgg[0].totalAmount : 0;

    // ===== COMPREHENSIVE STATS =====
    
    // Financial & Revenue Stats
    const now = new Date();
    const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const threeMonthsAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    // oneWeekAgo and oneDayAgo already declared above

    // Monthly/Quarterly Revenue Trends
    const monthlyRevenue = await Subscription.aggregate([
      {
        $match: {
          status: 'active',
          isActive: true,
          createdAt: { $gte: threeMonthsAgo }
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          revenue: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    // Revenue by Plan Type
    const revenueByPlan = await Subscription.aggregate([
      {
        $match: { status: 'active', isActive: true }
      },
      {
        $group: {
          _id: '$pricingType',
          totalRevenue: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      }
    ]);

    // Average Revenue Per Coach
    const avgRevenuePerCoach = payingCoaches > 0 ? totalRevenue / payingCoaches : 0;

    // Expiring Subscriptions (next 30 days)
    const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const expiringSubscriptions = await Subscription.countDocuments({
      status: 'active',
      isActive: true,
      endDate: { $gte: now, $lte: thirtyDaysFromNow }
    });

    // Cancelled Subscriptions
    const cancelledSubscriptions = await Subscription.countDocuments({
      status: 'canceled'
    });

    // Subscription Renewal Rate (approximate - based on active vs total)
    const totalSubscriptions = await Subscription.countDocuments();
    const renewalRate = totalSubscriptions > 0 ? (activeSubscriptions / totalSubscriptions) * 100 : 0;

    // User Analytics
    const newSignupsLast7Days = await User.countDocuments({
      createdAt: { $gte: oneWeekAgo }
    });
    const newSignupsLast30Days = await User.countDocuments({
      createdAt: { $gte: oneMonthAgo }
    });

    // Active vs Inactive Coaches
    const inactiveCoaches = totalCoaches - payingCoaches;
    const coachRetentionRate = totalCoaches > 0 ? (payingCoaches / totalCoaches) * 100 : 0;

    // Player Growth Rate
    const totalPlayers = await User.countDocuments({ role: 'user' });
    const playersLast30Days = await User.countDocuments({
      role: 'user',
      createdAt: { $gte: oneMonthAgo }
    });
    const playerGrowthRate = totalPlayers > 0 ? (playersLast30Days / totalPlayers) * 100 : 0;

    // Login Frequency Stats
    const frequentUsers = await User.countDocuments({
      lastLogin: { $gte: oneWeekAgo }
    });
    const userRetentionRate = totalUsers > 0 ? (frequentUsers / totalUsers) * 100 : 0;

    // Subscription Analytics
    const subscriptionsByStatus = await Subscription.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);

    // Average Subscription Duration (in days)
    const avgSubscriptionDuration = await Subscription.aggregate([
      {
        $match: { status: 'active', isActive: true }
      },
      {
        $project: {
          duration: {
            $divide: [
              { $subtract: ['$endDate', '$startDate'] },
              1000 * 60 * 60 * 24 // Convert to days
            ]
          }
        }
      },
      {
        $group: {
          _id: null,
          avgDuration: { $avg: '$duration' }
        }
      }
    ]);
    const avgDurationDays = avgSubscriptionDuration.length > 0 ? Math.round(avgSubscriptionDuration[0].avgDuration) : 0;

    // Team & Player Stats
    const totalTeams = await Team.countDocuments({ isActive: true });
    const teamsPerOrg = await Team.aggregate([
      {
        $match: { isActive: true }
      },
      {
        $group: {
          _id: '$organizationId',
          teamCount: { $sum: 1 }
        }
      },
      {
        $group: {
          _id: null,
          avgTeams: { $avg: '$teamCount' },
          maxTeams: { $max: '$teamCount' }
        }
      }
    ]);

    // Average Players Per Team
    const avgPlayersPerTeam = await PlayerTeam.aggregate([
      {
        $match: { status: 'active' }
      },
      {
        $group: {
          _id: '$teamId',
          playerCount: { $sum: 1 }
        }
      },
      {
        $group: {
          _id: null,
          avgPlayers: { $avg: '$playerCount' }
        }
      }
    ]);
    const avgPlayers = avgPlayersPerTeam.length > 0 ? Math.round(avgPlayersPerTeam[0].avgPlayers) : 0;

    // Team Utilization (seats filled vs available)
    const teamUtilization = await Team.aggregate([
      {
        $match: { isActive: true }
      },
      {
        $project: {
          utilization: {
            $multiply: [
              { $divide: ['$currentSeats', '$maxSeats'] },
              100
            ]
          }
        }
      },
      {
        $group: {
          _id: null,
          avgUtilization: { $avg: '$utilization' }
        }
      }
    ]);
    const avgTeamUtilization = teamUtilization.length > 0 ? Math.round(teamUtilization[0].avgUtilization) : 0;

    // Most Active Teams (by player count)
    const mostActiveTeams = await Team.aggregate([
      {
        $match: { isActive: true }
      },
      {
        $lookup: {
          from: 'playerteams',
          localField: '_id',
          foreignField: 'teamId',
          as: 'players'
        }
      },
      {
        $project: {
          name: 1,
          playerCount: { $size: { $filter: { input: '$players', as: 'p', cond: { $eq: ['$$p.status', 'active'] } } } },
          maxSeats: 1
        }
      },
      { $sort: { playerCount: -1 } },
      { $limit: 5 }
    ]);

    // Activity Metrics
    const sessionsLast7Days = await FieldPosition.countDocuments({
      createdAt: { $gte: oneWeekAgo }
    });
    const sessionsLast30Days = await FieldPosition.countDocuments({
      createdAt: { $gte: oneMonthAgo }
    });

    // Most Popular Scenarios (already calculated above as popularScenarios)
    
    // Player Engagement Score (sessions per player)
    const engagementScore = totalPlayers > 0 ? (totalSessions / totalPlayers) : 0;

    // Peak Usage Times (by hour)
    const peakUsageTimes = await FieldPosition.aggregate([
      {
        $project: {
          hour: { $hour: '$createdAt' }
        }
      },
      {
        $group: {
          _id: '$hour',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 5 }
    ]);

    const stats = {
      // Basic Stats
      totalUsers,
      usersByRole: usersByRole.reduce((acc, item) => {
        acc[item._id] = item.count;
        return acc;
      }, {}),
      activeUsers,
      totalSessions,
      sessionsThisWeek,
      scenariosCount,
      newUsersThisMonth,
      popularScenarios,
      recentActivity: formattedActivity,
      
      // Financial & Revenue
      financial: {
        totalRevenue,
        monthlyRevenue,
        revenueByPlan: revenueByPlan.reduce((acc, item) => {
          acc[item._id] = {
            revenue: item.totalRevenue,
            count: item.count
          };
          return acc;
        }, {}),
        avgRevenuePerCoach: Math.round(avgRevenuePerCoach * 100) / 100,
        expiringSubscriptions,
        cancelledSubscriptions,
        renewalRate: Math.round(renewalRate * 100) / 100,
      },

      // User Analytics
      userAnalytics: {
        newSignupsLast7Days,
        newSignupsLast30Days,
        totalPlayers,
        playersLast30Days,
        playerGrowthRate: Math.round(playerGrowthRate * 100) / 100,
        frequentUsers,
        userRetentionRate: Math.round(userRetentionRate * 100) / 100,
      },

      // Subscription Analytics
      subscriptionAnalytics: {
        activeSubscriptions,
        totalSubscriptions,
        subscriptionsByStatus: subscriptionsByStatus.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        avgDurationDays,
        expiringSubscriptions,
        cancelledSubscriptions,
        renewalRate: Math.round(renewalRate * 100) / 100,
      },

      // Coach Analytics
      coachAnalytics: {
        totalCoaches,
        payingCoaches,
        inactiveCoaches,
        coachRetentionRate: Math.round(coachRetentionRate * 100) / 100,
      },

      // Team & Player Stats
      teamStats: {
        totalTeams,
        activeTeams,
        avgTeamsPerOrg: teamsPerOrg.length > 0 ? Math.round(teamsPerOrg[0].avgTeams * 100) / 100 : 0,
        maxTeamsPerOrg: teamsPerOrg.length > 0 ? teamsPerOrg[0].maxTeams : 0,
        avgPlayersPerTeam: avgPlayers,
        avgTeamUtilization,
        mostActiveTeams,
      },

      // Activity Metrics
      activityMetrics: {
        sessionsLast7Days,
        sessionsLast30Days,
        engagementScore: Math.round(engagementScore * 100) / 100,
        peakUsageTimes,
      },

      // Billing Stats (legacy - kept for backward compatibility)
      billingStats: {
        totalCoaches,
        payingCoaches,
        activeTeams,
        activeSubscriptions,
        totalRevenue,
      },
    };
    
    res.json({
      success: true,
      data: stats
    });
    
  } catch (error) {
    console.error('Error fetching admin stats:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching statistics',
      error: error.message
    });
  }
});

// Get user list for admin dashboard
router.get('/users', protect, adminOnly, async (req, res) => {
  try {
    const { page = 1, limit = 10, search = '', role = '' } = req.query;
    const skip = (page - 1) * limit;
    
    // Build query
    const query = {};
    if (search) {
      query.$or = [
        { username: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
    }
    if (role) {
      query.role = role;
    }
    
    // Get users with pagination
    const users = await User.find(query)
      .select('-password')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();
    
    // Get total count for pagination
    const totalUsers = await User.countDocuments(query);
    
    // Format user data
    const formattedUsers = users.map(user => ({
      _id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      isActive: user.lastLogin && new Date(user.lastLogin) > new Date(Date.now() - 24 * 60 * 60 * 1000),
      joinedAt: user.createdAt,
      lastLogin: user.lastLogin
    }));
    
    res.json({
      success: true,
      data: {
        users: formattedUsers,
        pagination: {
          currentPage: parseInt(page),
          totalPages: Math.ceil(totalUsers / limit),
          totalUsers,
          hasNext: page * limit < totalUsers,
          hasPrev: page > 1
        }
      }
    });
    
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching users',
      error: error.message
    });
  }
});

// Create new user (admin only)
router.post('/users', protect, adminOnly, async (req, res) => {
  try {
    const { username, email, password, role } = req.body;
    
    // Validate required fields
    if (!username || !email || !password || !role) {
      return res.status(400).json({
        success: false,
        message: 'All fields are required'
      });
    }
    
    // Validate role
    const validRoles = ['user', 'coach', 'admin'];
    if (!validRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role. Must be user, coach, or admin'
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
        message: 'User with this email or username already exists'
      });
    }
    
    // Create new user
    console.log('Creating new user:', { username, email, role });
    const newUser = new User({
      username,
      email,
      password, // Will be hashed by the pre-save middleware
      role
    });
    
    // If creating a coach, generate registration token and link
    let registrationToken = null;
    let registrationLink = null;
    if (role === 'coach') {
      registrationToken = generateRegistrationToken();
      newUser.registrationToken = registrationToken;
      registrationLink = generateRegistrationLink(registrationToken);
      console.log('Generated registration token for coach:', registrationToken);
    }
    
    console.log('Saving user to database...');
    await newUser.save();
    console.log('User saved successfully:', newUser._id);
    
    // Return user data without password
    const userData = {
      _id: newUser._id,
      username: newUser.username,
      email: newUser.email,
      role: newUser.role,
      createdAt: newUser.createdAt
    };
    
    // Include registration link if coach was created
    if (role === 'coach' && registrationLink) {
      userData.registrationLink = registrationLink;
      userData.registrationToken = registrationToken;
    }
    
    res.status(201).json({
      success: true,
      message: 'User created successfully',
      data: userData
    });
    
  } catch (error) {
    console.error('Error creating user:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating user',
      error: error.message
    });
  }
});

// Delete user (admin only)
router.delete('/users/:id', protect, adminOnly, async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if user exists
    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    // Prevent admin from deleting themselves
    if (user._id.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'You cannot delete your own account'
      });
    }
    
    // Delete user
    await User.findByIdAndDelete(id);
    
    res.json({
      success: true,
      message: 'User deleted successfully'
    });
    
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({
      success: false,
      message: 'Error deleting user',
      error: error.message
    });
  }
});

// Update user (admin only)
router.put('/users/:id', protect, adminOnly, async (req, res) => {
  try {
    const { id } = req.params;
    const { username, email, role } = req.body;
    
    // Check if user exists
    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    // Validate role
    const validRoles = ['user', 'coach', 'admin'];
    if (role && !validRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role. Must be user, coach, or admin'
      });
    }
    
    // Check for duplicate email (if email is being changed)
    if (email && email !== user.email) {
      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: 'Email already exists'
        });
      }
    }
    
    // Check for duplicate username (if username is being changed)
    if (username && username !== user.username) {
      const existingUser = await User.findOne({ username });
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: 'Username already exists'
        });
      }
    }
    
    // Update user
    const updateData = {};
    if (username) updateData.username = username;
    if (email) updateData.email = email;
    if (role) updateData.role = role;
    
    const updatedUser = await User.findByIdAndUpdate(
      id, 
      updateData, 
      { new: true, runValidators: true }
    ).select('-password');
    
    res.json({
      success: true,
      message: 'User updated successfully',
      data: updatedUser
    });
    
  } catch (error) {
    console.error('Error updating user:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating user',
      error: error.message
    });
  }
});

// Get coach registration link and team info (admin only)
router.get('/coaches/:coachId/registration-link', protect, adminOnly, async (req, res) => {
  try {
    const { coachId } = req.params;
    
    const coach = await User.findById(coachId).select('username email registrationToken role');
    
    if (!coach) {
      return res.status(404).json({
        success: false,
        message: 'Coach not found'
      });
    }
    
    if (coach.role !== 'coach') {
      return res.status(400).json({
        success: false,
        message: 'User is not a coach'
      });
    }
    
    // If coach doesn't have a registration token, generate one
    if (!coach.registrationToken) {
      const registrationToken = generateRegistrationToken();
      coach.registrationToken = registrationToken;
      await coach.save();
    }
    
    // Get team members count (using new structure with legacy fallback)
    const players = await getCoachPlayers(coach._id);
    const teamMembersCount = players.length;
    
    // Generate registration link
    const registrationLink = generateRegistrationLink(coach.registrationToken);
    
    res.json({
      success: true,
      data: {
        coach: {
          _id: coach._id,
          username: coach.username,
          email: coach.email
        },
        registrationLink,
        registrationToken: coach.registrationToken,
        teamInfo: {
          currentMembers: teamMembersCount,
          maxMembers: 15,
          availableSlots: 15 - teamMembersCount
        }
      }
    });
    
  } catch (error) {
    console.error('Error fetching coach registration link:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching registration link',
      error: error.message
    });
  }
});

// Get coach team members (admin only)
router.get('/coaches/:coachId/team', protect, adminOnly, async (req, res) => {
  try {
    const { coachId } = req.params;
    
    const coach = await User.findById(coachId).select('username email role');
    
    if (!coach || coach.role !== 'coach') {
      return res.status(404).json({
        success: false,
        message: 'Coach not found'
      });
    }
    
    // Get team members (using new structure with legacy fallback)
    const teamMembers = await getCoachPlayers(coach._id);
    const teamMembersCount = teamMembers.length;
    
    // Format team members for response
    const formattedTeamMembers = teamMembers.map(member => ({
      username: member.username,
      email: member.email,
      createdAt: member.createdAt,
      lastLogin: member.lastLogin
    })).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    
    res.json({
      success: true,
      data: {
        coach: {
          _id: coach._id,
          username: coach.username,
          email: coach.email
        },
        teamMembers: formattedTeamMembers,
        teamInfo: {
          currentMembers: teamMembersCount,
          maxMembers: 15,
          availableSlots: 15 - teamMembersCount
        }
      }
    });
    
  } catch (error) {
    console.error('Error fetching coach team:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching team members',
      error: error.message
    });
  }
});

// Get detailed analytics with date range filter
router.get('/analytics', protect, adminOnly, async (req, res) => {
  try {
    const { startDate, endDate, groupBy = 'day' } = req.query;
    
    let start = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    let end = endDate ? new Date(endDate) : new Date();

    // Revenue trends
    const revenueTrends = await Subscription.aggregate([
      {
        $match: {
          createdAt: { $gte: start, $lte: end },
          status: 'active',
          isActive: true
        }
      },
      {
        $group: {
          _id: groupBy === 'day' 
            ? { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }
            : groupBy === 'week'
            ? { $dateToString: { format: '%Y-W%V', date: '$createdAt' } }
            : { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          revenue: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // User growth trends
    const userGrowthTrends = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: start, $lte: end }
        }
      },
      {
        $group: {
          _id: groupBy === 'day'
            ? { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }
            : groupBy === 'week'
            ? { $dateToString: { format: '%Y-W%V', date: '$createdAt' } }
            : { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          count: { $sum: 1 },
          coaches: { $sum: { $cond: [{ $eq: ['$role', 'coach'] }, 1, 0] } },
          players: { $sum: { $cond: [{ $eq: ['$role', 'user'] }, 1, 0] } }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Activity trends
    const activityTrends = await FieldPosition.aggregate([
      {
        $match: {
          createdAt: { $gte: start, $lte: end }
        }
      },
      {
        $group: {
          _id: groupBy === 'day'
            ? { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }
            : groupBy === 'week'
            ? { $dateToString: { format: '%Y-W%V', date: '$createdAt' } }
            : { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          sessions: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.json({
      success: true,
      data: {
        revenueTrends,
        userGrowthTrends,
        activityTrends,
        dateRange: { start, end }
      }
    });
  } catch (error) {
    console.error('Error fetching analytics:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching analytics',
      error: error.message
    });
  }
});

// Export data (CSV format)
router.get('/export', protect, adminOnly, async (req, res) => {
  try {
    const { type = 'users', format = 'csv' } = req.query;

    if (type === 'users') {
      const users = await User.find().select('username email role createdAt lastLogin').lean();
      
      if (format === 'csv') {
        const csvHeader = 'Username,Email,Role,Created At,Last Login\n';
        const csvRows = users.map(u => 
          `${u.username},${u.email || ''},${u.role},${u.createdAt},${u.lastLogin || ''}\n`
        ).join('');
        
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename=users-export.csv');
        res.send(csvHeader + csvRows);
      }
    } else if (type === 'subscriptions') {
      const subscriptions = await Subscription.find()
        .populate('coachId', 'username email')
        .populate('organizationId', 'name')
        .select('amount pricingType status startDate endDate createdAt')
        .lean();
      
      if (format === 'csv') {
        const csvHeader = 'Coach,Organization,Amount,Pricing Type,Status,Start Date,End Date,Created At\n';
        const csvRows = subscriptions.map(s => 
          `${s.coachId?.username || ''},${s.organizationId?.name || ''},${s.amount},${s.pricingType},${s.status},${s.startDate},${s.endDate},${s.createdAt}\n`
        ).join('');
        
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename=subscriptions-export.csv');
        res.send(csvHeader + csvRows);
      }
    } else if (type === 'teams') {
      const teams = await Team.find()
        .populate('coachId', 'username email')
        .populate('organizationId', 'name')
        .select('name passcode maxSeats currentSeats subscriptionStatus createdAt')
        .lean();
      
      if (format === 'csv') {
        const csvHeader = 'Team Name,Coach,Organization,Passcode,Max Seats,Current Seats,Status,Created At\n';
        const csvRows = teams.map(t => 
          `${t.name},${t.coachId?.username || ''},${t.organizationId?.name || ''},${t.passcode},${t.maxSeats},${t.currentSeats},${t.subscriptionStatus},${t.createdAt}\n`
        ).join('');
        
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename=teams-export.csv');
        res.send(csvHeader + csvRows);
      }
    } else {
      return res.status(400).json({
        success: false,
        message: 'Invalid export type. Must be users, subscriptions, or teams'
      });
    }
  } catch (error) {
    console.error('Error exporting data:', error);
    res.status(500).json({
      success: false,
      message: 'Error exporting data',
      error: error.message
    });
  }
});

// Get expiring subscriptions
router.get('/subscriptions/expiring', protect, adminOnly, async (req, res) => {
  try {
    const { days = 30 } = req.query;
    const futureDate = new Date(Date.now() + parseInt(days) * 24 * 60 * 60 * 1000);
    
    const expiring = await Subscription.find({
      status: 'active',
      isActive: true,
      endDate: { $gte: new Date(), $lte: futureDate }
    })
    .populate('coachId', 'username email')
    .populate('organizationId', 'name')
    .sort({ endDate: 1 })
    .lean();

    res.json({
      success: true,
      data: expiring
    });
  } catch (error) {
    console.error('Error fetching expiring subscriptions:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching expiring subscriptions',
      error: error.message
    });
  }
});

// Helper function to get time ago
function getTimeAgo(date) {
  const now = new Date();
  const diffInSeconds = Math.floor((now - date) / 1000);
  
  if (diffInSeconds < 60) return 'Just now';
  if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)} min ago`;
  if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)} hour ago`;
  return `${Math.floor(diffInSeconds / 86400)} day ago`;
}

export default router;
