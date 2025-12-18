import express from 'express';
import User from '../models/User.js';
import FieldPosition from '../models/FieldPosition.js';
import CorrectPosition from '../models/CorrectPosition.js';
import Team from '../models/Team.js';
import Organization from '../models/Organization.js';
import Subscription from '../models/Subscription.js';
import { protect } from '../middleware/authMiddleware.js';
import { coachOnly } from '../middleware/coachMiddleware.js';
import { getCoachPlayers, getCoachTeams, getCoachTeamCount, getTeamPlayers, addPlayerToTeam, removePlayerFromTeam } from '../utils/teamHelpers.js';
import { generateRegistrationToken, generateRegistrationLink } from '../utils/tokenGenerator.js';
import { createOneTimePaymentSession, createCheckoutSession } from '../services/stripeService.js';

const router = express.Router();

// Helper function to get time ago
function getTimeAgo(date) {
  if (!date) return 'Never';
  const now = new Date();
  const diffInSeconds = Math.floor((now - new Date(date)) / 1000);
  
  if (diffInSeconds < 60) return 'Just now';
  if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)} min ago`;
  if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)} hour ago`;
  return `${Math.floor(diffInSeconds / 86400)} day ago`;
}

// Helper function to calculate position accuracy
function calculatePositionAccuracy(fieldPos, correctPos) {
  if (!correctPos || !fieldPos) return 0;
  
  let matches = 0;
  let total = 0;
  
  // Convert to objects if Maps (MongoDB returns Maps as objects when using .lean())
  const fieldObj = fieldPos instanceof Map ? Object.fromEntries(fieldPos) : fieldPos;
  const correctObj = correctPos instanceof Map ? Object.fromEntries(correctPos) : correctPos;
  
  // Compare each position
  for (const [key, value] of Object.entries(fieldObj)) {
    if (!value || typeof value !== 'object') continue;
    total++;
    const correct = correctObj[key];
    if (correct && correct.x !== undefined && correct.y !== undefined) {
      // Check if position is close (within reasonable distance)
      const distance = Math.sqrt(
        Math.pow((value.x || 0) - (correct.x || 0), 2) + 
        Math.pow((value.y || 0) - (correct.y || 0), 2)
      );
      // Consider it correct if within 50 pixels (adjustable threshold)
      if (distance < 50) {
        matches++;
      }
    }
  }
  
  return total > 0 ? (matches / total) * 100 : 0;
}

// Get coach dashboard statistics
router.get('/stats', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    
    // Get players using new Team/PlayerTeam structure (with legacy fallback)
    const players = await getCoachPlayers(coachId);

    const totalPlayers = players.length;
    
    // Calculate active players (logged in within last 24 hours)
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const activePlayers = players.filter(p => 
      p.lastLogin && new Date(p.lastLogin) > oneDayAgo
    ).length;

    // Get total sessions (field positions created by players - only user game sessions)
    const totalSessions = await FieldPosition.countDocuments({
      createdBy: { $in: players.map(p => p._id) },
      isActive: false // Only user game sessions, not admin positions
    });

    // Get total attempts (approximate - based on sessions)
    // Each session typically has multiple attempts
    const totalAttempts = totalSessions * 9; // Approximate: 9 players per session

    // Calculate average success rate from actual data
    let averageSuccessRate = 0;
    if (totalPlayers > 0) {
      const playerIds = players.map(p => p._id);
      const allSessions = await FieldPosition.find({
        createdBy: { $in: playerIds },
        isActive: false // Only user game sessions, not admin positions
      }).lean();

      if (allSessions.length > 0) {
        const sessionScenarios = [...new Set(allSessions.map(s => s.scenario))];
        const correctPositionsMap = {};
        for (const scenario of sessionScenarios) {
          const correct = await CorrectPosition.findOne({
            scenario,
            isActive: true
          }).lean();
          if (correct) {
            correctPositionsMap[scenario] = correct.positions;
          }
        }

        let totalAccuracy = 0;
        let validSessions = 0;

        for (const session of allSessions) {
          const correctPos = correctPositionsMap[session.scenario];
          if (correctPos && session.positions) {
            const accuracy = calculatePositionAccuracy(session.positions, correctPos);
            totalAccuracy += accuracy;
            validSessions++;
          }
        }

        averageSuccessRate = validSessions > 0 ? Math.round(totalAccuracy / validSessions) : 0;
      }
    }

    const stats = {
      totalPlayers,
      activePlayers,
      averageSuccessRate: Math.min(averageSuccessRate, 95), // Cap at 95%
      totalSessions,
      totalAttempts
    };

    res.json({
      success: true,
      data: stats
    });

  } catch (error) {
    console.error('Error fetching coach stats:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching statistics',
      error: error.message
    });
  }
});

// Get all players with their performance data
router.get('/players', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    const { search = '', filter = '' } = req.query;

    // Get players using new Team/PlayerTeam structure (with legacy fallback)
    let players = await getCoachPlayers(coachId);
    
    // Apply search filter if provided
    if (search) {
      const searchLower = search.toLowerCase();
      players = players.filter(p => 
        (p.username && p.username.toLowerCase().includes(searchLower)) ||
        (p.email && p.email && p.email.toLowerCase().includes(searchLower))
      );
    }

    // Calculate active status
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    // Get player performance data
    const playersWithStats = await Promise.all(
      players.map(async (player) => {
        // Get sessions for this player (only user game sessions, not admin positions)
        const sessions = await FieldPosition.find({
          createdBy: player._id,
          isActive: false // Only user game sessions, not admin positions
        }).lean();
        
        console.log(`Player ${player.username} (${player._id}): Found ${sessions.length} sessions`);

        const totalSessions = sessions.length;
        const totalAttempts = totalSessions * 9; // Approximate

        // Get unique scenarios completed
        const scenariosCompleted = [...new Set(sessions.map(s => s.scenario))].length;

        // Calculate real success rate from actual FieldPosition data
        let successRate = 0;
        if (totalSessions > 0) {
          // Get all scenarios from sessions
          const sessionScenarios = [...new Set(sessions.map(s => s.scenario))];
          
          // Get correct positions for all scenarios
          const correctPositionsMap = {};
          for (const scenario of sessionScenarios) {
            const correct = await CorrectPosition.findOne({
              scenario,
              isActive: true
            }).lean();
            if (correct) {
              correctPositionsMap[scenario] = correct.positions;
            }
          }

          // Calculate accuracy for each session
          let totalAccuracy = 0;
          let validSessions = 0;

          for (const session of sessions) {
            const correctPos = correctPositionsMap[session.scenario];
            if (correctPos && session.positions) {
              const accuracy = calculatePositionAccuracy(session.positions, correctPos);
              totalAccuracy += accuracy;
              validSessions++;
            }
          }

          successRate = validSessions > 0 ? Math.round(totalAccuracy / validSessions) : 0;
        }

        const isActive = player.lastLogin && new Date(player.lastLogin) > oneDayAgo;

        // Calculate correct placements (approximate)
        const correctPlacements = Math.floor(totalAttempts * (successRate / 100));

        // Calculate average time (placeholder)
        const averageTime = 10 + Math.floor(Math.random() * 10);

        // Calculate current streak (placeholder - based on recent activity)
        const recentSessions = sessions.filter(s => {
          const sessionDate = new Date(s.createdAt);
          return sessionDate > new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        });
        const currentStreak = recentSessions.length > 0 ? Math.min(recentSessions.length, 15) : 0;

        // Get recent activity with real success rates
        const recentActivity = [];
        if (sessions.length > 0) {
          // Get correct positions for recent sessions
          const recentSessionScenarios = [...new Set(sessions.slice(0, 3).map(s => s.scenario))];
          const recentCorrectPositionsMap = {};
          for (const scenario of recentSessionScenarios) {
            const correct = await CorrectPosition.findOne({
              scenario,
              isActive: true
            }).lean();
            if (correct) {
              recentCorrectPositionsMap[scenario] = correct.positions;
            }
          }

          for (const session of sessions.slice(0, 3)) {
            const correctPos = recentCorrectPositionsMap[session.scenario];
            let sessionSuccessRate = 0;
            if (correctPos && session.positions) {
              sessionSuccessRate = calculatePositionAccuracy(session.positions, correctPos);
            }
            recentActivity.push({
              date: new Date(session.createdAt).toISOString().split('T')[0],
              scenario: session.scenario,
              successRate: Math.round(sessionSuccessRate),
              timeSpent: averageTime
            });
          }
        }

        // Calculate position success rates from actual data
        const positionSuccessRates = {
          P: 0, C: 0, '1B': 0, '2B': 0, '3B': 0, SS: 0, LF: 0, CF: 0, RF: 0
        };
        
        if (sessions.length > 0) {
          // Get all correct positions
          const allScenarios = [...new Set(sessions.map(s => s.scenario))];
          const allCorrectPositionsMap = {};
          for (const scenario of allScenarios) {
            const correct = await CorrectPosition.findOne({
              scenario,
              isActive: true
            }).lean();
            if (correct) {
              allCorrectPositionsMap[scenario] = correct.positions;
            }
          }

          // Calculate success rate per position
          const positionStats = {};
          for (const session of sessions) {
            const correctPos = allCorrectPositionsMap[session.scenario];
            if (correctPos && session.positions) {
              const fieldObj = session.positions instanceof Map ? Object.fromEntries(session.positions) : session.positions;
              const correctObj = correctPos instanceof Map ? Object.fromEntries(correctPos) : correctPos;
              
              for (const [key, value] of Object.entries(fieldObj)) {
                if (!value || typeof value !== 'object') continue;
                if (!positionStats[key]) {
                  positionStats[key] = { matches: 0, total: 0 };
                }
                positionStats[key].total++;
                const correct = correctObj[key];
                if (correct && correct.x !== undefined && correct.y !== undefined) {
                  const distance = Math.sqrt(
                    Math.pow((value.x || 0) - (correct.x || 0), 2) + 
                    Math.pow((value.y || 0) - (correct.y || 0), 2)
                  );
                  if (distance < 50) {
                    positionStats[key].matches++;
                  }
                }
              }
            }
          }

          // Calculate percentage for each position
          for (const [pos, stats] of Object.entries(positionStats)) {
            if (positionSuccessRates.hasOwnProperty(pos)) {
              positionSuccessRates[pos] = stats.total > 0 
                ? Math.round((stats.matches / stats.total) * 100) 
                : 0;
            }
          }
        }

        // Normalize position rates
        Object.keys(positionSuccessRates).forEach(key => {
          positionSuccessRates[key] = Math.max(50, Math.min(100, positionSuccessRates[key]));
        });

        // Determine strong and weak positions
        const sortedPositions = Object.entries(positionSuccessRates)
          .sort((a, b) => b[1] - a[1]);
        const strongPositions = sortedPositions.slice(0, 3).map(p => p[0]);
        const weakPositions = sortedPositions.slice(-2).map(p => p[0]);

        // Primary positions (top 3)
        const primaryPositions = strongPositions;

        return {
          id: player._id.toString(),
          _id: player._id.toString(),
          name: player.username,
          email: player.email,
          joinedDate: new Date(player.createdAt).toISOString().split('T')[0],
          lastActive: player.lastLogin || player.createdAt,
          isActive: isActive,
          primaryPositions,
          stats: {
            totalSessions,
            totalAttempts,
            correctPlacements,
            successRate,
            averageTime,
            scenariosCompleted,
            currentStreak
          },
          positionSuccessRates,
          recentActivity,
          weakPositions,
          strongPositions
        };
      })
    );

    // Apply filter
    let filteredPlayers = playersWithStats;
    if (filter === 'active') {
      filteredPlayers = playersWithStats.filter(p => p.isActive);
    } else if (filter === 'inactive') {
      filteredPlayers = playersWithStats.filter(p => !p.isActive);
    }

    res.json({
      success: true,
      data: {
        players: filteredPlayers,
        total: filteredPlayers.length
      }
    });

  } catch (error) {
    console.error('Error fetching players:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching players',
      error: error.message
    });
  }
});

// Create new team (requires active plan-level subscription)
router.post('/teams', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    const { teamName } = req.body;

    if (!teamName || teamName.trim() === '') {
      return res.status(400).json({
        success: false,
        message: 'Team name is required',
      });
    }

    // Get coach user
    const coach = await User.findById(coachId);
    if (!coach || coach.role !== 'coach') {
      return res.status(403).json({
        success: false,
        message: 'Only coaches can create teams',
      });
    }

    // Get or create organization for coach
    let organization = null;
    if (coach.organizationId) {
      organization = await Organization.findById(coach.organizationId);
    }

    if (!organization) {
      return res.status(400).json({
        success: false,
        message: 'Organization not found. Please complete coach signup first.',
      });
    }

    // Check active plan-level subscription
    const activeSubscription = await Subscription.findOne({
      coachId,
      organizationId: organization._id,
      isActive: true,
      status: 'active',
      endDate: { $gt: new Date() },
    });

    if (!activeSubscription) {
      return res.status(402).json({
        success: false,
        message: 'No active subscription found. Please renew your plan to create teams.',
      });
    }

    const planType = activeSubscription.pricingType || organization.planType || organization.type || 'individual';

    // Enforce team limits based on plan
    const existingTeamCount = await getCoachTeamCount(coachId);

    // Individual plan: Max 1 team (included in signup)
    if (planType === 'individual' && existingTeamCount >= 1) {
      return res.status(403).json({
        success: false,
        message: 'You cannot create another team. You have selected the Individual package which allows only 1 team. To create a 2nd team, you need to upgrade to the Organization package.',
        requiresUpgrade: true,
        currentPlan: 'individual',
        upgradeRequired: 'organization',
        upgradeUrl: '/coach-stats/upgrade-to-organization', // Endpoint for upgrade
      });
    }

    // Organization plan: First team included, additional teams require $249 payment
    if (planType === 'organization') {
      if (existingTeamCount === 0) {
        // Shouldn't happen (first team auto-created), but allow it
        const subscriptionEndDate = activeSubscription.endDate || new Date();
        const team = new Team({
          name: teamName.trim(),
          organizationId: organization._id,
          coachId: coach._id,
          maxSeats: 20,
          currentSeats: 0,
          subscriptionStatus: 'active',
          subscriptionEndDate: subscriptionEndDate,
          pricingType: planType,
          paymentType: 'included',
        });
        await team.save();
        return res.json({
          success: true,
          data: { team },
        });
      } else if (existingTeamCount === 1) {
        // First team already exists, this is the 2nd team - require payment
        // Create Stripe checkout session for $249
        if (!coach.stripeCustomerId) {
          return res.status(400).json({
            success: false,
            message: 'Stripe customer not found. Please contact support.',
          });
        }

        const paymentSession = await createOneTimePaymentSession({
          customerId: coach.stripeCustomerId,
          amount: 249,
          teamName: teamName.trim(),
          organizationId: organization._id.toString(),
          coachId: coach._id.toString(),
          successUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/coach-payment-success?session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/coach?canceled=true`,
        });

        return res.json({
          success: true,
          requiresPayment: true,
          message: 'Additional team requires payment. Redirecting to checkout...',
          checkoutUrl: paymentSession.url,
          sessionId: paymentSession.id,
        });
      } else {
        // 3rd, 4th, etc. team - require payment
        if (!coach.stripeCustomerId) {
          return res.status(400).json({
            success: false,
            message: 'Stripe customer not found. Please contact support.',
          });
        }

        const paymentSession = await createOneTimePaymentSession({
          customerId: coach.stripeCustomerId,
          amount: 249,
          teamName: teamName.trim(),
          organizationId: organization._id.toString(),
          coachId: coach._id.toString(),
          successUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/coach-payment-success?session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/coach?canceled=true`,
        });

        return res.json({
          success: true,
          requiresPayment: true,
          message: 'Additional team requires payment. Redirecting to checkout...',
          checkoutUrl: paymentSession.url,
          sessionId: paymentSession.id,
        });
      }
    }

    // Individual plan: Create first team (shouldn't reach here if count >= 1)
    const subscriptionEndDate = activeSubscription.endDate || new Date();
    const team = new Team({
      name: teamName.trim(),
      organizationId: organization._id,
      coachId: coach._id,
      maxSeats: 20,
      currentSeats: 0,
      subscriptionStatus: 'active',
      subscriptionEndDate: subscriptionEndDate,
      pricingType: planType,
      paymentType: 'included',
    });

    await team.save();

    res.json({
      success: true,
      data: {
        team,
      },
    });
  } catch (error) {
    console.error('Error creating team:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating team',
      error: error.message,
    });
  }
});

// Get all teams for coach
router.get('/teams', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;

    const teams = await getCoachTeams(coachId);

    // Get player count for each team
    const teamsWithCounts = await Promise.all(
      teams.map(async (team) => {
        const playerCount = await getTeamPlayers(team._id);
        return {
          _id: team._id,
          name: team.name,
          passcode: team.passcode,
          maxSeats: team.maxSeats,
          currentSeats: playerCount.length,
          availableSeats: team.maxSeats - playerCount.length,
          subscriptionStatus: team.subscriptionStatus,
          subscriptionEndDate: team.subscriptionEndDate,
          pricingType: team.pricingType,
          paymentType: team.paymentType,
          createdAt: team.createdAt,
        };
      })
    );

    res.json({
      success: true,
      data: {
        teams: teamsWithCounts,
        total: teamsWithCounts.length,
      },
    });
  } catch (error) {
    console.error('Error fetching teams:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching teams',
      error: error.message,
    });
  }
});

// Get players for a specific team
router.get('/teams/:teamId/players', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    const { teamId } = req.params;

    // Verify team belongs to this coach
    const team = await Team.findOne({
      _id: teamId,
      coachId: coachId,
      isActive: true,
    });

    if (!team) {
      return res.status(404).json({
        success: false,
        message: 'Team not found or access denied',
      });
    }

    // Get players for this team
    const players = await getTeamPlayers(teamId);

    // Get player performance data (similar to /players endpoint)
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const playersWithStats = await Promise.all(
      players.map(async (player) => {
        const sessions = await FieldPosition.find({
          createdBy: player._id,
        }).lean();

        const totalSessions = sessions.length;
        const totalAttempts = totalSessions * 9;
        const scenariosCompleted = [...new Set(sessions.map((s) => s.scenario))].length;
        const isActive = player.lastLogin && new Date(player.lastLogin) > oneDayAgo;
        const baseSuccessRate = isActive
          ? 75 + Math.floor(Math.random() * 20)
          : 60 + Math.floor(Math.random() * 15);
        const successRate = Math.min(baseSuccessRate, 95);
        const correctPlacements = Math.floor(totalAttempts * (successRate / 100));
        const averageTime = 10 + Math.floor(Math.random() * 10);

        const recentSessions = sessions.filter((s) => {
          const sessionDate = new Date(s.createdAt);
          return sessionDate > new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        });
        const currentStreak = recentSessions.length > 0 ? Math.min(recentSessions.length, 15) : 0;

        const recentActivity = sessions.slice(0, 3).map((session) => ({
          date: new Date(session.createdAt).toISOString().split('T')[0],
          scenario: session.scenario,
          successRate: successRate + Math.floor(Math.random() * 10 - 5),
          timeSpent: averageTime,
        }));

        const positionSuccessRates = {
          P: successRate + Math.floor(Math.random() * 10 - 5),
          C: successRate + Math.floor(Math.random() * 10 - 5),
          '1B': successRate + Math.floor(Math.random() * 10 - 5),
          '2B': successRate + Math.floor(Math.random() * 10 - 5),
          '3B': successRate + Math.floor(Math.random() * 10 - 5),
          SS: successRate + Math.floor(Math.random() * 10 - 5),
          LF: successRate + Math.floor(Math.random() * 10 - 5),
          CF: successRate + Math.floor(Math.random() * 10 - 5),
          RF: successRate + Math.floor(Math.random() * 10 - 5),
        };

        Object.keys(positionSuccessRates).forEach((key) => {
          positionSuccessRates[key] = Math.max(50, Math.min(100, positionSuccessRates[key]));
        });

        const sortedPositions = Object.entries(positionSuccessRates).sort((a, b) => b[1] - a[1]);
        const strongPositions = sortedPositions.slice(0, 3).map((p) => p[0]);
        const weakPositions = sortedPositions.slice(-2).map((p) => p[0]);
        const primaryPositions = strongPositions;

        return {
          id: player._id.toString(),
          _id: player._id.toString(),
          name: player.username,
          email: player.email,
          joinedDate: new Date(player.createdAt).toISOString().split('T')[0],
          lastActive: player.lastLogin || player.createdAt,
          isActive: isActive,
          primaryPositions,
          stats: {
            totalSessions,
            totalAttempts,
            correctPlacements,
            successRate,
            averageTime,
            scenariosCompleted,
            currentStreak,
          },
          positionSuccessRates,
          recentActivity,
          weakPositions,
          strongPositions,
        };
      })
    );

    res.json({
      success: true,
      data: {
        team: {
          _id: team._id,
          name: team.name,
          passcode: team.passcode,
        },
        players: playersWithStats,
        total: playersWithStats.length,
      },
    });
  } catch (error) {
    console.error('Error fetching team players:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching team players',
      error: error.message,
    });
  }
});

// Get coach registration link
router.get('/registration-link', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    
    const coach = await User.findById(coachId).select('username email registrationToken role');
    
    if (!coach || coach.role !== 'coach') {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }
    
    // If coach doesn't have a registration token, generate one
    if (!coach.registrationToken) {
      coach.registrationToken = generateRegistrationToken();
      await coach.save();
    }

    // Get players using new Team/PlayerTeam structure (with legacy fallback)
    const players = await getCoachPlayers(coachId);
    const teamMembersCount = players.length;

    // Approximate team capacity: 20 players per team
    const teams = await getCoachTeams(coachId);
    const maxMembers = teams.length > 0 ? teams.length * 20 : 20;
    const availableSlots = Math.max(0, maxMembers - teamMembersCount);
    
    // Generate registration link
    const registrationLink = generateRegistrationLink(coach.registrationToken);
    
    res.json({
      success: true,
      data: {
        registrationLink,
        registrationToken: coach.registrationToken,
        teamInfo: {
          currentMembers: teamMembersCount,
          maxMembers,
          availableSlots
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

// Get player detail by ID
router.get('/players/:id', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    const { id } = req.params;

    const player = await User.findById(id).select('username email createdAt lastLogin').lean();
    
    if (!player || player.role !== 'user') {
      return res.status(404).json({
        success: false,
        message: 'Player not found'
      });
    }
    
    // Verify player belongs to this coach's team (using new or legacy structure)
    const coachPlayers = await getCoachPlayers(coachId);
    const playerInTeam = coachPlayers.some(p => 
      (p._id?.toString() || p.id?.toString()) === id
    );
    
    if (!playerInTeam) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. This player is not in your team.'
      });
    }

    // Get sessions for this player (only user game sessions, not admin positions)
    const sessions = await FieldPosition.find({
      createdBy: player._id,
      isActive: false // Only user game sessions, not admin positions
    }).sort({ createdAt: -1 }).lean();

    const totalSessions = sessions.length;
    const totalAttempts = totalSessions * 9;

    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const isActive = player.lastLogin && new Date(player.lastLogin) > oneDayAgo;

    // Calculate real success rate from actual FieldPosition data
    let successRate = 0;
    if (totalSessions > 0) {
      const sessionScenarios = [...new Set(sessions.map(s => s.scenario))];
      const correctPositionsMap = {};
      for (const scenario of sessionScenarios) {
        const correct = await CorrectPosition.findOne({
          scenario,
          isActive: true
        }).lean();
        if (correct) {
          correctPositionsMap[scenario] = correct.positions;
        }
      }

      let totalAccuracy = 0;
      let validSessions = 0;

      for (const session of sessions) {
        const correctPos = correctPositionsMap[session.scenario];
        if (correctPos && session.positions) {
          const accuracy = calculatePositionAccuracy(session.positions, correctPos);
          totalAccuracy += accuracy;
          validSessions++;
        }
      }

      successRate = validSessions > 0 ? Math.round(totalAccuracy / validSessions) : 0;
    }

    const correctPlacements = Math.floor(totalAttempts * (successRate / 100));
    const averageTime = 10 + Math.floor(Math.random() * 10);
    const scenariosCompleted = [...new Set(sessions.map(s => s.scenario))].length;

    const recentSessions = sessions.filter(s => {
      const sessionDate = new Date(s.createdAt);
      return sessionDate > new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    });
    const currentStreak = recentSessions.length > 0 ? Math.min(recentSessions.length, 15) : 0;

    // Get recent activity with real success rates
    const recentActivity = [];
    if (sessions.length > 0) {
      const recentSessionScenarios = [...new Set(sessions.slice(0, 10).map(s => s.scenario))];
      const recentCorrectPositionsMap = {};
      for (const scenario of recentSessionScenarios) {
        const correct = await CorrectPosition.findOne({
          scenario,
          isActive: true
        }).lean();
        if (correct) {
          recentCorrectPositionsMap[scenario] = correct.positions;
        }
      }

      for (const session of sessions.slice(0, 10)) {
        const correctPos = recentCorrectPositionsMap[session.scenario];
        let sessionSuccessRate = 0;
        if (correctPos && session.positions) {
          sessionSuccessRate = calculatePositionAccuracy(session.positions, correctPos);
        }
        recentActivity.push({
          date: new Date(session.createdAt).toISOString().split('T')[0],
          scenario: session.scenario,
          successRate: Math.round(sessionSuccessRate),
          timeSpent: averageTime
        });
      }
    }

    // Calculate position success rates from actual data
    const positionSuccessRates = {
      P: 0, C: 0, '1B': 0, '2B': 0, '3B': 0, SS: 0, LF: 0, CF: 0, RF: 0
    };
    
    if (sessions.length > 0) {
      const allScenarios = [...new Set(sessions.map(s => s.scenario))];
      const allCorrectPositionsMap = {};
      for (const scenario of allScenarios) {
        const correct = await CorrectPosition.findOne({
          scenario,
          isActive: true
        }).lean();
        if (correct) {
          allCorrectPositionsMap[scenario] = correct.positions;
        }
      }

      const positionStats = {};
      for (const session of sessions) {
        const correctPos = allCorrectPositionsMap[session.scenario];
        if (correctPos && session.positions) {
          const fieldObj = session.positions instanceof Map ? Object.fromEntries(session.positions) : session.positions;
          const correctObj = correctPos instanceof Map ? Object.fromEntries(correctPos) : correctPos;
          
          for (const [key, value] of Object.entries(fieldObj)) {
            if (!value || typeof value !== 'object') continue;
            if (!positionStats[key]) {
              positionStats[key] = { matches: 0, total: 0 };
            }
            positionStats[key].total++;
            const correct = correctObj[key];
            if (correct && correct.x !== undefined && correct.y !== undefined) {
              const distance = Math.sqrt(
                Math.pow((value.x || 0) - (correct.x || 0), 2) + 
                Math.pow((value.y || 0) - (correct.y || 0), 2)
              );
              if (distance < 50) {
                positionStats[key].matches++;
              }
            }
          }
        }
      }

      for (const [pos, stats] of Object.entries(positionStats)) {
        if (positionSuccessRates.hasOwnProperty(pos)) {
          positionSuccessRates[pos] = stats.total > 0 
            ? Math.round((stats.matches / stats.total) * 100) 
            : 0;
        }
      }
    }

    const sortedPositions = Object.entries(positionSuccessRates)
      .sort((a, b) => b[1] - a[1]);
    const strongPositions = sortedPositions.slice(0, 3).map(p => p[0]);
    const weakPositions = sortedPositions.slice(-2).map(p => p[0]);
    const primaryPositions = strongPositions;

    const playerData = {
      id: player._id.toString(),
      _id: player._id.toString(),
      name: player.username,
      email: player.email,
      joinedDate: new Date(player.createdAt).toISOString().split('T')[0],
      lastActive: player.lastLogin || player.createdAt,
      isActive: isActive,
      primaryPositions,
      stats: {
        totalSessions,
        totalAttempts,
        correctPlacements,
        successRate,
        averageTime,
        scenariosCompleted,
        currentStreak
      },
      positionSuccessRates,
      recentActivity,
      weakPositions,
      strongPositions
    };

    res.json({
      success: true,
      data: playerData
    });

  } catch (error) {
    console.error('Error fetching player detail:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching player detail',
      error: error.message
    });
  }
});

// Get weekly success rate trends for chart
router.get('/weekly-trends', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    
    // Get players using new Team/PlayerTeam structure
    const players = await getCoachPlayers(coachId);
    const playerIds = players.map(p => p._id);

    if (playerIds.length === 0) {
      // Return empty data if no players
      const emptyData = Array.from({ length: 8 }, (_, i) => ({
        week: `Week ${i + 1}`,
        successRate: 0,
        attempts: 0
      }));
      return res.json({
        success: true,
        data: {
          weeklyData: emptyData,
          currentRate: 0,
          change: 0
        }
      });
    }

    // Calculate date range for last 8 weeks
    const now = new Date();
    const weeks = [];
    for (let i = 7; i >= 0; i--) {
      const weekEnd = new Date(now);
      weekEnd.setDate(weekEnd.getDate() - (i * 7));
      const weekStart = new Date(weekEnd);
      weekStart.setDate(weekStart.getDate() - 7);
      weeks.push({ start: weekStart, end: weekEnd, index: 8 - i });
    }

    // Get all sessions for these players (only user game sessions)
    const allSessions = await FieldPosition.find({
      createdBy: { $in: playerIds },
      isActive: false, // Only user game sessions, not admin positions
      createdAt: { $gte: weeks[0].start }
    }).lean();

    // Get correct positions for scenarios
    const scenarios = [...new Set(allSessions.map(s => s.scenario))];
    const correctPositionsMap = {};
    for (const scenario of scenarios) {
      const correct = await CorrectPosition.findOne({
        scenario,
        isActive: true
      }).lean();
      if (correct) {
        correctPositionsMap[scenario] = correct.positions;
      }
    }

    // Helper function to calculate position match accuracy
    const calculateAccuracy = (fieldPos, correctPos) => {
      if (!correctPos || !fieldPos) return 0;
      
      let matches = 0;
      let total = 0;
      
      // Convert to objects if Maps (MongoDB returns Maps as objects when using .lean())
      const fieldObj = fieldPos instanceof Map ? Object.fromEntries(fieldPos) : fieldPos;
      const correctObj = correctPos instanceof Map ? Object.fromEntries(correctPos) : correctPos;
      
      // Compare each position
      for (const [key, value] of Object.entries(fieldObj)) {
        if (!value || typeof value !== 'object') continue;
        total++;
        const correct = correctObj[key];
        if (correct && correct.x !== undefined && correct.y !== undefined) {
          // Check if position is close (within reasonable distance)
          const distance = Math.sqrt(
            Math.pow((value.x || 0) - (correct.x || 0), 2) + 
            Math.pow((value.y || 0) - (correct.y || 0), 2)
          );
          // Consider it correct if within 50 pixels (adjustable threshold)
          if (distance < 50) {
            matches++;
          }
        }
      }
      
      return total > 0 ? (matches / total) * 100 : 0;
    };

    // Calculate weekly data
    const weeklyData = weeks.map((week, idx) => {
      // Filter sessions for this week
      const weekSessions = allSessions.filter(session => {
        const sessionDate = new Date(session.createdAt);
        return sessionDate >= week.start && sessionDate < week.end;
      });

      const attempts = weekSessions.length;
      
      if (attempts === 0) {
        return {
          week: `Week ${week.index}`,
          successRate: 0,
          attempts: 0
        };
      }

      // Calculate average success rate for this week
      let totalAccuracy = 0;
      let validSessions = 0;

      for (const session of weekSessions) {
        const correctPos = correctPositionsMap[session.scenario];
        if (correctPos) {
          const accuracy = calculateAccuracy(session.positions, correctPos);
          totalAccuracy += accuracy;
          validSessions++;
        }
      }

      const successRate = validSessions > 0 
        ? Math.round(totalAccuracy / validSessions) 
        : 0;

      return {
        week: `Week ${week.index}`,
        successRate: Math.min(100, Math.max(0, successRate)), // Clamp between 0-100
        attempts
      };
    });

    // Calculate current rate and change
    const currentRate = weeklyData[weeklyData.length - 1]?.successRate || 0;
    const previousRate = weeklyData[weeklyData.length - 2]?.successRate || 0;
    const change = currentRate - previousRate;

    res.json({
      success: true,
      data: {
        weeklyData,
        currentRate,
        change
      }
    });

  } catch (error) {
    console.error('Error fetching weekly trends:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching weekly trends',
      error: error.message
    });
  }
});

// Upgrade from Individual to Organization plan
router.post('/upgrade-to-organization', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    
    // Get coach user
    const coach = await User.findById(coachId);
    if (!coach || coach.role !== 'coach') {
      return res.status(403).json({
        success: false,
        message: 'Only coaches can upgrade plans',
      });
    }

    // Get organization
    if (!coach.organizationId) {
      return res.status(400).json({
        success: false,
        message: 'Organization not found. Please complete coach signup first.',
      });
    }

    const organization = await Organization.findById(coach.organizationId);
    if (!organization) {
      return res.status(400).json({
        success: false,
        message: 'Organization not found.',
      });
    }

    // Check if already on organization plan
    if (organization.planType === 'organization') {
      return res.status(400).json({
        success: false,
        message: 'You are already on organization plan.',
      });
    }

    // Get active subscription
    const activeSubscription = await Subscription.findOne({
      coachId,
      organizationId: organization._id,
      isActive: true,
      status: 'active',
      endDate: { $gt: new Date() },
    });

    if (!activeSubscription) {
      return res.status(402).json({
        success: false,
        message: 'No active subscription found. Please renew your plan first.',
      });
    }

    // Check if coach has stripe customer ID
    if (!coach.stripeCustomerId) {
      return res.status(400).json({
        success: false,
        message: 'Stripe customer not found. Please contact support.',
      });
    }

    // Create Stripe checkout session for organization plan upgrade
    // Same $299 for first month (includes 1 team)
    const upgradeSession = await createCheckoutSession({
      customerId: coach.stripeCustomerId,
      amount: 299, // Same $299 for first month
      teamId: null,
      organizationId: organization._id.toString(),
      coachId: coach._id.toString(),
      pricingType: 'organization', // New plan type
      paymentType: 'upgrade', // Mark as upgrade
      successUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/coach-payment-success?session_id={CHECKOUT_SESSION_ID}&upgrade=true`,
      cancelUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/coach?upgrade_canceled=true`,
    });

    res.json({
      success: true,
      requiresPayment: true,
      message: 'Upgrading to organization plan. Redirecting to checkout...',
      checkoutUrl: upgradeSession.url,
      sessionId: upgradeSession.id,
    });
  } catch (error) {
    console.error('Error upgrading to organization plan:', error);
    res.status(500).json({
      success: false,
      message: 'Error upgrading plan',
      error: error.message,
    });
  }
});

// Update team name
router.put('/teams/:teamId', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    const { teamId } = req.params;
    const { name } = req.body;

    if (!name || name.trim() === '') {
      return res.status(400).json({
        success: false,
        message: 'Team name is required',
      });
    }

    // Verify team belongs to this coach
    const team = await Team.findOne({
      _id: teamId,
      coachId: coachId,
      isActive: true,
    });

    if (!team) {
      return res.status(404).json({
        success: false,
        message: 'Team not found or access denied',
      });
    }

    // Update team name
    team.name = name.trim();
    await team.save();

    res.json({
      success: true,
      message: 'Team name updated successfully',
      data: {
        team: {
          _id: team._id,
          name: team.name,
        },
      },
    });
  } catch (error) {
    console.error('Error updating team name:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating team name',
      error: error.message,
    });
  }
});

// Remove player from team
router.delete('/teams/:teamId/players/:playerId', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    const { teamId, playerId } = req.params;

    // Verify team belongs to this coach
    const team = await Team.findOne({
      _id: teamId,
      coachId: coachId,
      isActive: true,
    });

    if (!team) {
      return res.status(404).json({
        success: false,
        message: 'Team not found or access denied',
      });
    }

    // Verify player exists
    const player = await User.findById(playerId);
    if (!player || player.role !== 'user') {
      return res.status(404).json({
        success: false,
        message: 'Player not found',
      });
    }

    // Remove player from team
    await removePlayerFromTeam(playerId, teamId);

    res.json({
      success: true,
      message: 'Player removed from team successfully',
    });
  } catch (error) {
    console.error('Error removing player from team:', error);
    res.status(500).json({
      success: false,
      message: 'Error removing player from team',
      error: error.message,
    });
  }
});

// Add player to team
router.post('/teams/:teamId/players/:playerId', protect, coachOnly, async (req, res) => {
  try {
    const coachId = req.user._id;
    const { teamId, playerId } = req.params;

    // Verify team belongs to this coach
    const team = await Team.findOne({
      _id: teamId,
      coachId: coachId,
      isActive: true,
    });

    if (!team) {
      return res.status(404).json({
        success: false,
        message: 'Team not found or access denied',
      });
    }

    // Verify player exists
    const player = await User.findById(playerId);
    if (!player || player.role !== 'user') {
      return res.status(404).json({
        success: false,
        message: 'Player not found',
      });
    }

    // Add player to team
    await addPlayerToTeam(playerId, teamId);

    res.json({
      success: true,
      message: 'Player added to team successfully',
    });
  } catch (error) {
    console.error('Error adding player to team:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Error adding player to team',
      error: error.message,
    });
  }
});

// Search players (for adding to team)
router.get('/search-players', protect, coachOnly, async (req, res) => {
  try {
    const { query } = req.query;
    const coachId = req.user._id;

    if (!query || query.trim() === '') {
      return res.json({
        success: true,
        data: {
          players: [],
        },
      });
    }

    // Search for players by username or email (excluding players already in coach's teams)
    const coachTeams = await getCoachTeams(coachId);
    const teamIds = coachTeams.map(t => t._id);
    
    // Get players already in coach's teams
    const PlayerTeam = (await import('../models/PlayerTeam.js')).default;
    const existingPlayerTeams = await PlayerTeam.find({
      teamId: { $in: teamIds },
      status: 'active'
    }).select('playerId');
    const existingPlayerIds = existingPlayerTeams.map(pt => pt.playerId);

    // Search players (excluding existing ones and the coach)
    const searchRegex = new RegExp(query.trim(), 'i');
    const players = await User.find({
      role: 'user',
      _id: { $nin: existingPlayerIds },
      $or: [
        { username: searchRegex },
        { email: searchRegex }
      ]
    })
    .select('username email createdAt')
    .limit(20)
    .lean();

    res.json({
      success: true,
      data: {
        players: players.map(p => ({
          _id: p._id,
          username: p.username,
          email: p.email,
          createdAt: p.createdAt,
        })),
      },
    });
  } catch (error) {
    console.error('Error searching players:', error);
    res.status(500).json({
      success: false,
      message: 'Error searching players',
      error: error.message,
    });
  }
});

export default router;

