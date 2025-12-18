import express from 'express';
import FieldPosition from '../models/FieldPosition.js';
import CorrectPosition from '../models/CorrectPosition.js';
import { protect as authMiddleware } from '../middleware/authMiddleware.js';
import { userSubscriptionRequired } from '../middleware/userMiddleware.js';

const router = express.Router();

// Get positions for specific scenario (for users)
router.get('/positions/:scenario', authMiddleware, userSubscriptionRequired, async (req, res) => {
  try {
    const { scenario } = req.params;
    const fieldPosition = await FieldPosition.findOne({ scenario, isActive: true })
      .populate('createdBy', 'name email');
    
    if (fieldPosition) {
      res.json({ 
        success: true, 
        hasAdminPositions: true,
        positions: fieldPosition.positions,
        setBy: 'admin',
        timestamp: fieldPosition.updatedAt,
        adminName: fieldPosition.createdBy.name
      });
    } else {
      res.json({ 
        success: true, 
        hasAdminPositions: false,
        positions: null,
        setBy: 'none',
        timestamp: null,
        adminName: null
      });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get all scenarios (for user dashboard)
router.get('/scenarios', authMiddleware, userSubscriptionRequired, async (req, res) => {
  try {
    const Scenario = (await import('../models/Scenario.js')).default;
    const scenarios = await Scenario.find({ isActive: true })
      .select('name description icon createdAt')
      .sort({ createdAt: -1 })
      .lean();
    
    console.log(`✅ Fetched ${scenarios.length} scenarios for user dashboard`);
    
    // Only add Base Positions if no scenarios exist in database
    // If admin has created scenarios, use only those (don't add Base Positions manually)
    if (scenarios.length === 0) {
      // No scenarios in database - return default Base Positions
      const basePositionScenario = {
        name: 'Base Positions',
        description: 'Starting defensive positions',
        icon: '🏟️',
        createdAt: new Date()
      };
      return res.json({ success: true, scenarios: [basePositionScenario] });
    }
    
    // Admin has created scenarios - return only those (don't add Base Positions manually)
    res.json({ success: true, scenarios: scenarios });
  } catch (error) {
    console.error('❌ Error fetching scenarios:', error);
    // Return default scenario on error
    res.json({ 
      success: true, 
      scenarios: [{
        name: 'Base Positions',
        description: 'Starting defensive positions',
        icon: '🏟️',
        createdAt: new Date()
      }]
    });
  }
});

// Get correct positions for validation (for users)
router.get('/correct-positions/:scenario', authMiddleware, userSubscriptionRequired, async (req, res) => {
  try {
    const { scenario } = req.params;
    const correctPosition = await CorrectPosition.findOne({ scenario, isActive: true });
    
    if (correctPosition) {
      res.json({ 
        success: true, 
        hasCorrectPositions: true,
        positions: correctPosition.positions
      });
    } else {
      res.json({ 
        success: true, 
        hasCorrectPositions: false,
        positions: null
      });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Save user's game session (FieldPosition)
router.post('/save-session', authMiddleware, userSubscriptionRequired, async (req, res) => {
  try {
    console.log('📥 Received save-session request:', {
      userId: req.user?._id?.toString(),
      bodyKeys: Object.keys(req.body),
      hasScenario: !!req.body.scenario,
      hasPositions: !!req.body.positions
    });

    const { scenario, positions } = req.body;
    const userId = req.user._id;

    if (!scenario || !positions) {
      console.error('❌ Missing required fields:', { scenario: !!scenario, positions: !!positions });
      return res.status(400).json({ 
        success: false, 
        message: 'Scenario and positions are required' 
      });
    }

    // Mongoose automatically converts plain objects to Maps, but ensure it's valid
    // Check if positions is a valid object/Map
    if (!positions || (typeof positions !== 'object' && !(positions instanceof Map))) {
      console.error('❌ Invalid positions format:', typeof positions);
      return res.status(400).json({ 
        success: false, 
        message: 'Invalid positions format' 
      });
    }

    // Save user's game session with isActive: false (so it doesn't conflict with admin positions)
    // Mongoose will automatically convert plain object to Map
    const fieldPosition = new FieldPosition({
      scenario,
      positions, // Mongoose handles conversion from plain object to Map
      createdBy: userId,
      isActive: false // User sessions are inactive (only admin positions are active)
    });

    await fieldPosition.save();

    console.log('✅ User session saved successfully:', {
      sessionId: fieldPosition._id.toString(),
      userId: userId.toString(),
      scenario,
      isActive: fieldPosition.isActive,
      createdAt: fieldPosition.createdAt,
      positionsCount: positions instanceof Map ? positions.size : Object.keys(positions).length
    });

    res.json({ 
      success: true, 
      message: 'Game session saved successfully',
      sessionId: fieldPosition._id
    });
  } catch (error) {
    console.error('❌ Error saving user session:', error);
    console.error('Error stack:', error.stack);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

export default router;
