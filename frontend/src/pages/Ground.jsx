import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, Menu, RefreshCw } from 'lucide-react';
import { useSocket } from '../context/SocketContext';
import { Stage, Layer, Line as KonvaLine, Arrow as KonvaArrow, Circle } from 'react-konva';
import api from '../api/axios';

const FieldVisualizer = () => {
  const navigate = useNavigate();
  const { 
    isConnected, 
    hasAdminPositions, 
    getAdminPositions, 
    requestUserPositions,
    requestUserGuidelines,
    getGuidelines,
    hasGuidelines
  } = useSocket();
  // Base positions (starting positions)
  const basePositions = {
    P: { x: 50, y: 56, color: 'bg-emerald-500', label: 'P' },
    C: { x: 50, y: 75, color: 'bg-blue-500', label: 'C' },
    '1B': { x: 68, y: 66, color: 'bg-purple-500', label: '1B' },
    '2B': { x: 58, y: 52, color: 'bg-pink-500', label: '2B' },
    '3B': { x: 35, y: 66, color: 'bg-orange-500', label: '3B' },
    SS: { x: 42, y: 52, color: 'bg-cyan-500', label: 'SS' },
    LF: { x: 28, y: 32, color: 'bg-amber-500', label: 'LF' },
    CF: { x: 50, y: 24, color: 'bg-emerald-500', label: 'CF' },
    RF: { x: 72, y: 32, color: 'bg-indigo-500', label: 'RF' }
  };

  // Scenario-based positions
  const scenarioPositions = {
    "Fly ball to LF": {
      P: { x: 50, y: 45, color: 'bg-emerald-500', label: 'P' }, // Move to backup position between mound and 2B
      C: { x: 60, y: 70, color: 'bg-blue-500', label: 'C' }, // Follow runner to 1B to back up
      '1B': { x: 68, y: 66, color: 'bg-purple-500', label: '1B' }, // Cover the bag after runner touches
      '2B': { x: 50, y: 52, color: 'bg-pink-500', label: '2B' }, // Cover 2B, receive throw
      '3B': { x: 35, y: 66, color: 'bg-orange-500', label: '3B' }, // Stay close to 3B bag
      SS: { x: 40, y: 35, color: 'bg-cyan-500', label: 'SS' }, // Line up relay throw from LF
      LF: { x: 20, y: 20, color: 'bg-amber-500', label: 'LF' }, // Make hard throw to 2B
      CF: { x: 30, y: 15, color: 'bg-emerald-500', label: 'CF' }, // Back up LF
      RF: { x: 65, y: 30, color: 'bg-indigo-500', label: 'RF' } // Back up position toward infield
    },
    "Ground ball to SS": {
      P: { x: 50, y: 60, color: 'bg-emerald-500', label: 'P' }, // Cover 1B
      C: { x: 50, y: 75, color: 'bg-blue-500', label: 'C' }, // Stay at home
      '1B': { x: 68, y: 66, color: 'bg-purple-500', label: '1B' }, // Cover 1B
      '2B': { x: 50, y: 52, color: 'bg-pink-500', label: '2B' }, // Cover 2B
      '3B': { x: 35, y: 66, color: 'bg-orange-500', label: '3B' }, // Cover 3B
      SS: { x: 45, y: 45, color: 'bg-cyan-500', label: 'SS' }, // Field the ball
      LF: { x: 25, y: 25, color: 'bg-amber-500', label: 'LF' }, // Back up SS
      CF: { x: 50, y: 20, color: 'bg-emerald-500', label: 'CF' }, // Back up SS
      RF: { x: 75, y: 25, color: 'bg-indigo-500', label: 'RF' } // Back up SS
    },
    "Bunt Defense": {
      P: { x: 50, y: 50, color: 'bg-emerald-500', label: 'P' }, // Charge the bunt
      C: { x: 50, y: 70, color: 'bg-blue-500', label: 'C' }, // Field the bunt
      '1B': { x: 68, y: 66, color: 'bg-purple-500', label: '1B' }, // Cover 1B
      '2B': { x: 50, y: 52, color: 'bg-pink-500', label: '2B' }, // Cover 2B
      '3B': { x: 35, y: 66, color: 'bg-orange-500', label: '3B' }, // Cover 3B
      SS: { x: 50, y: 40, color: 'bg-cyan-500', label: 'SS' }, // Cover 2B
      LF: { x: 25, y: 25, color: 'bg-amber-500', label: 'LF' }, // Back up 3B
      CF: { x: 50, y: 20, color: 'bg-emerald-500', label: 'CF' }, // Back up 2B
      RF: { x: 75, y: 25, color: 'bg-indigo-500', label: 'RF' } // Back up 1B
    }
  };

  const [positions, setPositions] = useState(basePositions);
  const [validationResults, setValidationResults] = useState({});
  const [showValidation, setShowValidation] = useState(false);
  const [chancesLeft, setChancesLeft] = useState(3);
  const [attemptsUsed, setAttemptsUsed] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [playerAttempts, setPlayerAttempts] = useState({}); // Track attempts per player
  const [gameStarted, setGameStarted] = useState(false); // Game start state
  
  // Session stats tracking
  const [sessionStats, setSessionStats] = useState({
    correct: 0,
    total: 0,
    score: 0
  });

  const [dragging, setDragging] = useState(null);
  const [totalMoves, setTotalMoves] = useState(9);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedScenario, setSelectedScenario] = useState('Base Positions');
  const [showBrowseModal, setShowBrowseModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [scenarios, setScenarios] = useState([]);
  const [loadingScenarios, setLoadingScenarios] = useState(true);
  const [isAdminControlled, setIsAdminControlled] = useState(false);
  const [adminNotification, setAdminNotification] = useState(null);
  const [lastRequestedScenario, setLastRequestedScenario] = useState(null);
  const [adminPositionsSet, setAdminPositionsSet] = useState(false);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const fieldRef = useRef(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [guidelinesVisible, setGuidelinesVisible] = useState(false);
  const [correctPositions, setCorrectPositions] = useState(null); // Store correct positions for validation
  const [guidelineAnimation, setGuidelineAnimation] = useState(0); // 0 to 1 for animation progress
  const [initialShowComplete, setInitialShowComplete] = useState(false); // Track if initial show is done
  const [sequentialMode, setSequentialMode] = useState(false); // Sequential mode after initial show
  const [currentSequentialIndex, setCurrentSequentialIndex] = useState(0); // Current guideline index in sequential mode
  const [previousPositions, setPreviousPositions] = useState(null); // Track previous positions to detect player movement
  const [waitingForPlayerMove, setWaitingForPlayerMove] = useState(false); // Track if we're waiting for player to move before showing next guideline
  const [dragStartPosition, setDragStartPosition] = useState(null); // Track position when drag starts

  // Fetch correct positions for validation
  useEffect(() => {
    const fetchCorrectPositions = async () => {
      if (selectedScenario) {
        try {
          const response = await api.get(`/user/correct-positions/${encodeURIComponent(selectedScenario)}`);
          if (response.data.success && response.data.hasCorrectPositions) {
            // Convert Map to object
            const positionsObj = {};
            if (response.data.positions) {
              Object.keys(response.data.positions).forEach(key => {
                const pos = response.data.positions[key];
                if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
                  positionsObj[key] = {
                    x: pos.x,
                    y: pos.y,
                    color: pos.color || 'bg-gray-500',
                    label: pos.label || key
                  };
                }
              });
            }
            setCorrectPositions(positionsObj);
          } else {
            setCorrectPositions(null);
          }
        } catch (error) {
          console.error('Error fetching correct positions:', error);
          setCorrectPositions(null);
        }
      }
    };
    fetchCorrectPositions();
  }, [selectedScenario]);

  // Check for admin positions when component mounts or scenario changes
  useEffect(() => {
    if (isConnected && selectedScenario && selectedScenario !== lastRequestedScenario) {
      setLastRequestedScenario(selectedScenario);
      requestUserPositions(selectedScenario);
      requestUserGuidelines(selectedScenario);
      // Reset guidelines state when scenario changes
      setInitialShowComplete(false);
      setSequentialMode(false);
      setCurrentSequentialIndex(0);
      setGuidelinesVisible(false);
      setGuidelineAnimation(0);
      setPreviousPositions(null);
      setWaitingForPlayerMove(false);
      setDragStartPosition(null);
    }
  }, [isConnected, selectedScenario]);

  // Measure field size for Konva overlay
  useEffect(() => {
    const updateSize = () => {
      const el = fieldRef.current;
      if (!el) return;
      const width = el.clientWidth || 0;
      const height = el.clientHeight || 0;
      setStageSize({ width, height });
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [sidebarVisible]);

  // Auto-hide guidelines after 4 seconds whenever they arrive/change
  // Only show guidelines if game has started
  const guidelineShapes = (getGuidelines(selectedScenario)?.shapes) || [];
  
  // Filter only black guidelines for sequential mode (memoized)
  const blackGuidelines = useMemo(() => {
    return guidelineShapes.filter(g => {
      const stroke = g.stroke || '#000000';
      // Check if color is black (can be #000000, #000, black, or rgb(0,0,0))
      return stroke.toLowerCase() === '#000000' || 
             stroke.toLowerCase() === '#000' || 
             stroke.toLowerCase() === 'black' ||
             stroke === 'rgb(0, 0, 0)';
    });
  }, [guidelineShapes]);
  
  // Initial show: All guidelines at once, then hide after 4 seconds
  useEffect(() => {
    if (gameStarted && guidelineShapes.length > 0 && !initialShowComplete) {
      setGuidelinesVisible(true);
      setSequentialMode(false);
      setCurrentSequentialIndex(0);
      setGuidelineAnimation(0); // Reset animation
      
      // Animate guidelines in
      const duration = 800; // 800ms animation
      const startTime = Date.now();
      const animate = () => {
        const elapsed = Date.now() - startTime;
        const progress = Math.min(elapsed / duration, 1);
        setGuidelineAnimation(progress);
        if (progress < 1) {
          requestAnimationFrame(animate);
        }
      };
      requestAnimationFrame(animate);
      
      // Hide after 4 seconds and start sequential mode
      const t = setTimeout(() => {
        // Fade out before hiding
        const fadeOutStart = Date.now();
        const fadeOutDuration = 300;
        const fadeOut = () => {
          const elapsed = Date.now() - fadeOutStart;
          const progress = Math.min(elapsed / fadeOutDuration, 1);
          setGuidelineAnimation(1 - progress);
          if (progress < 1) {
            requestAnimationFrame(fadeOut);
          } else {
            setGuidelinesVisible(false);
            setInitialShowComplete(true);
            console.log('Starting sequential mode - black guidelines count:', blackGuidelines.length);
            setSequentialMode(true);
            setCurrentSequentialIndex(0); // Start with first guideline
          }
        };
        requestAnimationFrame(fadeOut);
      }, 4000);
      return () => clearTimeout(t);
    } else if (!gameStarted) {
      // Reset when game stops
      setGuidelinesVisible(false);
      setGuidelineAnimation(0);
      setInitialShowComplete(false);
      setSequentialMode(false);
      setCurrentSequentialIndex(0);
      setPreviousPositions(null);
      setWaitingForPlayerMove(false);
      setDragStartPosition(null);
    }
  }, [guidelineShapes.length, selectedScenario, gameStarted, initialShowComplete]);

  // Sequential mode: Show guidelines one by one (ONLY BLACK GUIDELINES)
  // Show first guideline immediately, then wait for player movement before showing next
  useEffect(() => {
    // In sequential mode, only show black guidelines
    if (sequentialMode && gameStarted && blackGuidelines.length > 0 && currentSequentialIndex < blackGuidelines.length) {
      const currentGuideline = blackGuidelines[currentSequentialIndex];
      
      console.log('Sequential mode active:', {
        sequentialMode,
        gameStarted,
        blackGuidelinesCount: blackGuidelines.length,
        currentIndex: currentSequentialIndex,
        currentGuideline: currentGuideline?.id,
        waitingForPlayerMove
      });
      
      // Show current guideline
      setGuidelinesVisible(true);
      setGuidelineAnimation(0);
      setWaitingForPlayerMove(true); // Wait for player to move before showing next
      
      // Animate in
      const duration = 600;
      const startTime = Date.now();
      const animate = () => {
        const elapsed = Date.now() - startTime;
        const progress = Math.min(elapsed / duration, 1);
        setGuidelineAnimation(progress);
        if (progress < 1) {
          requestAnimationFrame(animate);
        }
      };
      requestAnimationFrame(animate);
    } else if (sequentialMode && blackGuidelines.length === 0) {
      // No black guidelines, hide
      console.log('Sequential mode but no black guidelines found');
      setGuidelinesVisible(false);
    } else if (sequentialMode) {
      console.log('Sequential mode conditions not met:', {
        sequentialMode,
        gameStarted,
        blackGuidelinesLength: blackGuidelines.length,
        currentSequentialIndex,
        required: blackGuidelines.length
      });
    }
  }, [sequentialMode, currentSequentialIndex, blackGuidelines, gameStarted, waitingForPlayerMove]);

  // Capture positions snapshot when showing a new guideline in sequential mode
  useEffect(() => {
    if (sequentialMode && gameStarted && currentSequentialIndex < blackGuidelines.length) {
      // Capture current positions as baseline for detecting movement
      // Use a small delay to ensure positions are stable
      const timer = setTimeout(() => {
        setPreviousPositions({ ...positions });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [currentSequentialIndex, sequentialMode, gameStarted, blackGuidelines.length, positions]);

  // Function to advance to next guideline after player movement
  const advanceToNextGuideline = () => {
    if (!sequentialMode || !waitingForPlayerMove || !gameStarted) return;
    
    // Fade out current guideline
    const fadeOutStart = Date.now();
    const fadeOutDuration = 300;
    const fadeOut = () => {
      const elapsed = Date.now() - fadeOutStart;
      const progress = Math.min(elapsed / fadeOutDuration, 1);
      setGuidelineAnimation(1 - progress);
      if (progress < 1) {
        requestAnimationFrame(fadeOut);
      } else {
        // Move to next black guideline
        if (currentSequentialIndex < blackGuidelines.length - 1) {
          setCurrentSequentialIndex(currentSequentialIndex + 1);
          setWaitingForPlayerMove(false); // Reset waiting state
          setPreviousPositions({ ...positions }); // Update previous positions
        } else {
          // All black guidelines shown, restart from beginning
          setCurrentSequentialIndex(0);
          setWaitingForPlayerMove(false);
          setPreviousPositions({ ...positions });
        }
      }
    };
    requestAnimationFrame(fadeOut);
  };

  // Check if admin has set positions for current scenario
  useEffect(() => {
    if (hasAdminPositions(selectedScenario)) {
      const adminData = getAdminPositions(selectedScenario);
      if (adminData && adminData.positions && !adminPositionsSet) {
        setPositions(adminData.positions);
        setAdminPositionsSet(true);
        setIsAdminControlled(false); // User can still drag on admin positions
        setAdminNotification(`Admin has set positions for ${selectedScenario}. You have 3 attempts to position correctly.`);
        setTimeout(() => setAdminNotification(null), 5000);
        // Reset attempts when admin positions are loaded
        setAttemptsUsed(0);
        setChancesLeft(3);
        setGameOver(false);
      }
    } else {
      setIsAdminControlled(false);
      setAdminNotification(null);
      setAdminPositionsSet(false);
    }
  }, [selectedScenario, hasAdminPositions, getAdminPositions, adminPositionsSet]);

  // Fetch scenarios from API
  useEffect(() => {
    const fetchScenarios = async () => {
      setLoadingScenarios(true);
      try {
        const response = await api.get('/user/scenarios');
        console.log('Scenarios API response:', response.data);
        console.log('Response status:', response.status);
        
        if (response.data && response.data.success) {
          const fetchedScenarios = response.data.scenarios || [];
          console.log('Fetched scenarios count:', fetchedScenarios.length);
          console.log('Fetched scenarios:', fetchedScenarios);
          
          if (fetchedScenarios.length > 0) {
            setScenarios(fetchedScenarios);
            // Set first scenario as selected if current selected scenario not found
            const foundScenario = fetchedScenarios.find(s => s.name === selectedScenario);
            if (!foundScenario) {
              console.log('Selected scenario not found, setting to first:', fetchedScenarios[0].name);
              setSelectedScenario(fetchedScenarios[0].name);
            } else {
              console.log('Selected scenario found:', selectedScenario);
            }
          } else {
            console.log('No scenarios found in database, using default');
            setScenarios([
              { name: 'Base Positions', description: 'Starting defensive positions', icon: '🏟️' }
            ]);
          }
        } else {
          console.error('API response not successful:', response.data);
          // Fallback to default
          setScenarios([
            { name: 'Base Positions', description: 'Starting defensive positions', icon: '🏟️' }
          ]);
        }
      } catch (error) {
        console.error('Error fetching scenarios:', error);
        console.error('Error details:', error.response?.data || error.message);
        // Fallback to default scenarios if API fails
        setScenarios([
          { name: 'Base Positions', description: 'Starting defensive positions', icon: '🏟️' }
        ]);
      } finally {
        setLoadingScenarios(false);
      }
    };
    fetchScenarios();
  }, []);

  const filteredScenarios = scenarios.filter(scenario =>
    scenario.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    scenario.description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Function to handle scenario change
  const handleScenarioChange = (scenarioName) => {
    setSelectedScenario(scenarioName);
    setDropdownOpen(false);
    
    // Reset validation and chances when changing scenario
    setValidationResults({});
    setChancesLeft(3);
    setGameOver(false);
    setGameStarted(false); // Reset game start state when scenario changes
    setPlayerAttempts({}); // Reset player attempts
    // Reset session stats
    setSessionStats({ correct: 0, total: 0, score: 0 });
    
    // Update player positions based on scenario
    if (scenarioName === 'Base Positions') {
      setPositions(basePositions);
    } else if (scenarioPositions[scenarioName]) {
      // Use hardcoded positions if available
      setPositions(scenarioPositions[scenarioName]);
    } else {
      // For new scenarios, use base positions as default
      setPositions(basePositions);
    }
    
    // Request admin positions and guidelines for new scenario
    if (isConnected) {
      requestUserPositions(scenarioName);
      requestUserGuidelines(scenarioName);
    }
  };

  // Function to reset to base positions for current scenario
  const resetPositions = () => {
    // Reset to base positions for current scenario, don't change scenario
    if (selectedScenario === 'Base Positions') {
      setPositions(basePositions);
    } else if (scenarioPositions[selectedScenario]) {
      // Use hardcoded positions if available
      setPositions(scenarioPositions[selectedScenario]);
    } else {
      // For new scenarios, use base positions as default
      setPositions(basePositions);
    }
    
    // Don't change scenario, just reset positions and game state
    setValidationResults({});
    setShowValidation(false);
    setChancesLeft(3);
    setGameOver(false);
    setGameStarted(false); // Reset game start state
    setPlayerAttempts({}); // Reset player attempts
    // Reset session stats
    setSessionStats({ correct: 0, total: 0, score: 0 });
    
    // Request admin positions for current scenario if available
    if (isConnected) {
      requestUserPositions(selectedScenario);
    }
  };

  // Real-time validation function
  const validatePlayerPosition = (playerKey, newPosition) => {
    console.log('Validating player:', playerKey, 'at position:', newPosition);
    // Use admin-set correct positions if available, otherwise use hardcoded positions
    const correctPositionsForValidation = correctPositions || scenarioPositions[selectedScenario] || basePositions;
    const correctPos = correctPositionsForValidation[playerKey];
    
    console.log('Correct position for', playerKey, ':', correctPos);
    
    if (correctPos) {
      const distance = Math.sqrt(
        Math.pow(newPosition.x - correctPos.x, 2) + 
        Math.pow(newPosition.y - correctPos.y, 2)
      );
      
      const isCorrect = distance <= 8; // 8% tolerance
      
      console.log('Distance:', distance, 'Is correct:', isCorrect);
      
      setValidationResults(prev => {
        const wasAlreadyCorrect = prev[playerKey]?.isCorrect;
        const newResults = {
          ...prev,
          [playerKey]: {
            isCorrect,
            distance: Math.round(distance * 10) / 10,
            correctX: correctPos.x,
            correctY: correctPos.y
          }
        };
        
        // Update session stats when player position is validated
        if (isCorrect && !wasAlreadyCorrect) {
          // Only count if this is a new correct validation (not already correct)
          setSessionStats(prevStats => {
            const newCorrect = prevStats.correct + 1;
            const newTotal = prevStats.total + 1;
            const newScore = newTotal > 0 ? Math.round((newCorrect / newTotal) * 100) : 0;
            return { correct: newCorrect, total: newTotal, score: newScore };
          });
        } else if (!isCorrect && !wasAlreadyCorrect) {
          // Count incorrect attempts (only if wasn't already validated)
          setSessionStats(prevStats => {
            const newTotal = prevStats.total + 1;
            const newScore = newTotal > 0 ? Math.round((prevStats.correct / newTotal) * 100) : 0;
            return { ...prevStats, total: newTotal, score: newScore };
          });
        }
        
        // Check if all positions are correct
        setTimeout(async () => {
          const allCorrect = Object.keys(correctPositionsForValidation).every(key =>
            newResults[key] && newResults[key].isCorrect
          );
          
          if (allCorrect) {
            // Save game session when all positions are correct
            try {
              const positionsToSave = positions instanceof Map 
                ? Object.fromEntries(positions) 
                : positions;
              
              console.log('🔄 All correct - Attempting to save session:', { 
                scenario: selectedScenario, 
                positionsCount: Object.keys(positionsToSave).length 
              });
              
              const response = await api.post('/user/save-session', {
                scenario: selectedScenario,
                positions: positionsToSave
              });
              console.log('✅ All correct session saved successfully:', response.data);
            } catch (error) {
              console.error('❌ Error saving all correct session:', error.response?.data || error.message);
              console.error('Full error:', error);
            }
            
            // Show win popup with video
            const showWinPopup = () => {
              // Create popup container
              const popup = document.createElement('div');
              popup.id = 'winPopup';
              popup.style.cssText = `
                position: fixed;
                top: 0;
                left: 0;
                width: 100vw;
                height: 100vh;
                background: rgba(0, 0, 0, 0.9);
                display: flex;
                justify-content: center;
                align-items: center;
                z-index: 99999;
                font-family: Arial, sans-serif;
              `;
              
              // Create content div
              const contentDiv = document.createElement('div');
              contentDiv.style.cssText = `
                background: white;
                padding: 40px;
                border-radius: 20px;
                text-align: center;
                max-width: 800px;
                width: 95%;
                box-shadow: 0 20px 40px rgba(0,0,0,0.5);
                max-height: 90vh;
                overflow-y: auto;
              `;
              
              // Create title
              const title = document.createElement('h2');
              title.textContent = '🎉 Well Played!';
              title.style.cssText = `
                color: #10b981;
                margin-bottom: 20px;
                font-size: 32px;
                font-weight: bold;
              `;
              
              // Create message
              const message = document.createElement('p');
              message.textContent = 'Congratulations! You won! All positions are correct!';
              message.style.cssText = `
                color: #374151;
                margin-bottom: 30px;
                font-size: 20px;
              `;
              
              // Create YouTube iframe
              const video = document.createElement('iframe');
              video.id = 'winVideo';
              video.width = 500;
              video.height = 280;
              video.src = 'https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&mute=1&controls=1&rel=0';
              video.frameBorder = '0';
              video.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
              video.allowFullscreen = true;
              video.style.cssText = `
                border-radius: 15px;
                margin-bottom: 20px;
                width: 100%;
                max-width: 500px;
                height: 280px;
                border: none;
              `;
              
              // Create button container
              const buttonContainer = document.createElement('div');
              buttonContainer.style.cssText = `
                display: flex;
                gap: 15px;
                justify-content: center;
                flex-wrap: wrap;
                margin-top: 20px;
                padding: 20px;
                background: #f9fafb;
                border-radius: 10px;
                border: 2px solid #e5e7eb;
              `;
              
              // Create skip button
              const skipButton = document.createElement('button');
              skipButton.id = 'skipButton';
              skipButton.textContent = '⏭️ Skip Video';
              skipButton.style.cssText = `
                background: #f59e0b;
                color: white;
                border: 2px solid #d97706;
                padding: 15px 30px;
                border-radius: 10px;
                font-size: 18px;
                cursor: pointer;
                font-weight: bold;
                min-width: 160px;
                box-shadow: 0 4px 8px rgba(0,0,0,0.2);
                transition: all 0.3s ease;
              `;
              
              // Create back button
              const backButton = document.createElement('button');
              backButton.id = 'backButton';
              backButton.textContent = '← Back';
              backButton.style.cssText = `
                background: #6b7280;
                color: white;
                border: 2px solid #4b5563;
                padding: 15px 30px;
                border-radius: 10px;
                font-size: 18px;
                cursor: pointer;
                font-weight: bold;
                min-width: 140px;
                box-shadow: 0 4px 8px rgba(0,0,0,0.2);
                transition: all 0.3s ease;
              `;
              
              // Create OK button
              const okButton = document.createElement('button');
              okButton.id = 'closeWinPopup';
              okButton.textContent = 'OK';
              okButton.style.cssText = `
                background: #10b981;
                color: white;
                border: 2px solid #059669;
                padding: 15px 30px;
                border-radius: 10px;
                font-size: 18px;
                cursor: pointer;
                font-weight: bold;
                min-width: 140px;
                box-shadow: 0 4px 8px rgba(0,0,0,0.2);
                transition: all 0.3s ease;
              `;
              
              // Assemble popup
              buttonContainer.appendChild(skipButton);
              buttonContainer.appendChild(backButton);
              buttonContainer.appendChild(okButton);
              contentDiv.appendChild(title);
              contentDiv.appendChild(message);
              contentDiv.appendChild(video);
              contentDiv.appendChild(buttonContainer);
              popup.appendChild(contentDiv);
              
              // Add to body
              document.body.appendChild(popup);
              
              // Debug: Check if buttons exist
              console.log('Buttons created:', {
                skipButton: document.getElementById('skipButton'),
                backButton: document.getElementById('backButton'),
                okButton: document.getElementById('closeWinPopup')
              });
              
              // Test: Add a simple alert to confirm popup is working
              setTimeout(() => {
                console.log('Popup should be visible now. Buttons:', {
                  skipVisible: document.getElementById('skipButton')?.offsetHeight > 0,
                  backVisible: document.getElementById('backButton')?.offsetHeight > 0,
                  okVisible: document.getElementById('closeWinPopup')?.offsetHeight > 0
                });
              }, 100);
              
              // Add event listeners
              skipButton.onclick = () => {
                console.log('Skip button clicked');
                document.body.removeChild(popup);
                resetGameAfterWin();
              };
              
              okButton.onclick = () => {
                console.log('OK button clicked');
                document.body.removeChild(popup);
                resetGameAfterWin();
              };
              
              backButton.onclick = () => {
                console.log('Back button clicked');
                document.body.removeChild(popup);
                // Just close popup, don't reset game
              };
              
              // YouTube iframe doesn't have onended event, so we'll rely on buttons
              // video.onended = () => {
              //   document.body.removeChild(popup);
              //   resetGameAfterWin();
              // };
              
              // Add escape key listener
              const handleEscape = (e) => {
                if (e.key === 'Escape') {
                  document.body.removeChild(popup);
                  document.removeEventListener('keydown', handleEscape);
                }
              };
              document.addEventListener('keydown', handleEscape);
            };
            
            const resetGameAfterWin = () => {
              // Complete page reset
              setValidationResults({}); // Clear all validation signs
              setShowValidation(false); // Hide validation display
              setAttemptsUsed(0); // Reset attempts
              setChancesLeft(3); // Reset chances
              setGameOver(false); // Reset game over
              setAdminPositionsSet(false); // Allow admin positions to be set again
              setPlayerAttempts({}); // Reset player attempts
              setGameStarted(false); // Reset game start state
              
              // Show admin positions again
              if (hasAdminPositions(selectedScenario)) {
                const adminData = getAdminPositions(selectedScenario);
                if (adminData && adminData.positions) {
                  setPositions(adminData.positions);
                  setIsAdminControlled(false);
                  setAdminNotification(`Game won! Admin positions reset for ${selectedScenario}. You have 3 attempts again.`);
                  setTimeout(() => setAdminNotification(null), 5000);
                }
              }
            };
            
            showWinPopup();
          }
        }, 100);
        
        return newResults;
      });
      
      // If wrong position, increment attempts for this specific player
      if (!isCorrect) {
        console.log('Wrong position! Player attempts:', playerAttempts[playerKey] + 1);
        
        // Increment attempts for this specific player
        setPlayerAttempts(prev => ({
          ...prev,
          [playerKey]: (prev[playerKey] || 0) + 1
        }));
        
        // Check if this player has reached 3 attempts
        if ((playerAttempts[playerKey] || 0) + 1 >= 3) {
          alert(`❌ Player ${playerKey} has reached maximum attempts (3). This player cannot be moved anymore.`);
        }
        
        // Check if 3 players have reached max attempts (game over condition)
        // We need to check after the current player's attempts are updated
        const updatedPlayerAttempts = {
          ...playerAttempts,
          [playerKey]: (playerAttempts[playerKey] || 0) + 1
        };
        
        const playersWithMaxAttempts = Object.keys(updatedPlayerAttempts).filter(key => 
          updatedPlayerAttempts[key] >= 3
        );
        
        console.log('Game Over Check:', {
          currentPlayer: playerKey,
          updatedAttempts: updatedPlayerAttempts,
          playersWithMaxAttempts,
          count: playersWithMaxAttempts.length
        });
        
        if (playersWithMaxAttempts.length === 3) {
          console.log('🎯 GAME OVER TRIGGERED! 3 players with max attempts:', playersWithMaxAttempts);
          console.log('Current player just reached 3 attempts:', playerKey, 'Total attempts:', updatedPlayerAttempts[playerKey]);
          setTimeout(async () => {
            const correctPositionsForCheck = correctPositions || scenarioPositions[selectedScenario] || basePositions;
            const allCorrect = Object.keys(correctPositionsForCheck).every(key => 
              validationResults[key] && validationResults[key].isCorrect
            );
            
            if (!allCorrect) {
              // Game lost - save session before reset
              try {
                // Convert positions to plain object if needed
                const positionsToSave = positions instanceof Map 
                  ? Object.fromEntries(positions) 
                  : positions;
                  
                console.log('🔄 Game over - Attempting to save session:', { 
                  scenario: selectedScenario, 
                  positionsCount: Object.keys(positionsToSave).length 
                });
                
                const response = await api.post('/user/save-session', {
                  scenario: selectedScenario,
                  positions: positionsToSave
                });
                console.log('✅ Game over session saved successfully:', response.data);
              } catch (error) {
                console.error('❌ Error saving game over session:', error.response?.data || error.message);
                console.error('Full error:', error);
              }
              
              // Game lost - show admin positions and reset
              alert('❌ Game Over! 3 players have reached maximum attempts. Showing admin positions.');
              
              // Complete page reset
              setValidationResults({}); // Clear all validation signs
              setShowValidation(false); // Hide validation display
              setAttemptsUsed(0); // Reset attempts
              setChancesLeft(3); // Reset chances
              setGameOver(false); // Reset game over
              setAdminPositionsSet(false); // Allow admin positions to be set again
              setPlayerAttempts({}); // Reset player attempts
              setGameStarted(false); // Reset game start state
              
              if (hasAdminPositions(selectedScenario)) {
                const adminData = getAdminPositions(selectedScenario);
                if (adminData && adminData.positions) {
                  setPositions(adminData.positions);
                  setIsAdminControlled(false);
                  setAdminNotification(`Game over! Admin positions reset for ${selectedScenario}. You have 3 attempts again.`);
                  setTimeout(() => setAdminNotification(null), 5000);
                }
              }
            }
          }, 1000);
        }
      }
    }
  };

  // Function to validate player positions
  const validatePositions = async () => {
    // Use admin-set correct positions if available, otherwise use hardcoded positions
    const correctPositionsForValidation = correctPositions || scenarioPositions[selectedScenario] || basePositions;
    const results = {};
    let correctCount = 0;
    let totalCount = 0;
    const previousResults = validationResults;

    Object.keys(positions).forEach(player => {
      const currentPos = positions[player];
      const correctPos = correctPositionsForValidation[player];
      
      if (correctPos) {
        // Check if player is within acceptable range (within 8% of correct position)
        const distance = Math.sqrt(
          Math.pow(currentPos.x - correctPos.x, 2) + 
          Math.pow(currentPos.y - correctPos.y, 2)
        );
        
        const isCorrect = distance <= 8; // 8% tolerance
        results[player] = {
          isCorrect,
          distance: Math.round(distance * 10) / 10,
          correctX: correctPos.x,
          correctY: correctPos.y
        };
        
        if (isCorrect) correctCount++;
        totalCount++;
      }
    });
    
    // Update session stats after validation (only count new validations)
    setSessionStats(prev => {
      // Count only newly correct positions (not already correct)
      let newCorrectCount = 0;
      let newTotalCount = 0;
      
      Object.keys(results).forEach(player => {
        const wasAlreadyCorrect = previousResults[player]?.isCorrect;
        const isNowCorrect = results[player]?.isCorrect;
        
        if (isNowCorrect && !wasAlreadyCorrect) {
          newCorrectCount++;
          newTotalCount++;
        } else if (!wasAlreadyCorrect) {
          newTotalCount++;
        }
      });
      
      const newCorrect = prev.correct + newCorrectCount;
      const newTotal = prev.total + newTotalCount;
      const newScore = newTotal > 0 ? Math.round((newCorrect / newTotal) * 100) : 0;
      return { correct: newCorrect, total: newTotal, score: newScore };
    });

    setValidationResults(results);
    setShowValidation(true);
    
    // Save game session to backend
    try {
      // Convert positions to plain object if needed
      const positionsToSave = positions instanceof Map 
        ? Object.fromEntries(positions) 
        : positions;
      
      console.log('🔄 Attempting to save session:', { 
        scenario: selectedScenario, 
        positionsCount: Object.keys(positionsToSave).length,
        positionsType: positions instanceof Map ? 'Map' : typeof positions
      });
      
      const response = await api.post('/user/save-session', {
        scenario: selectedScenario,
        positions: positionsToSave
      });
      console.log('✅ Game session saved successfully:', response.data);
    } catch (error) {
      console.error('❌ Error saving game session:', error.response?.data || error.message);
      console.error('Full error:', error);
      // Don't show error to user, just log it
    }
    
    // Show feedback message
    const percentage = Math.round((correctCount / totalCount) * 100);
    if (percentage === 100) {
      alert(`🎉 Perfect! All players are in correct positions! (${correctCount}/${totalCount})`);
    } else if (percentage >= 80) {
      alert(`👍 Good job! ${correctCount}/${totalCount} players are correctly positioned (${percentage}%)`);
    } else if (percentage >= 60) {
      alert(`⚠️ Not bad! ${correctCount}/${totalCount} players are correctly positioned (${percentage}%). Keep practicing!`);
    } else {
      alert(`❌ Keep trying! Only ${correctCount}/${totalCount} players are correctly positioned (${percentage}%). Review the scenario and try again.`);
    }
  };

  const handleMouseDown = (key, e) => {
    e.preventDefault();
    
    // Check if game has started
    if (!gameStarted) {
      alert('⚠️ Please click "Start Game" button to begin positioning players!');
      return;
    }
    
    // Check if player has reached max attempts (3)
    if (playerAttempts[key] >= 3) {
      alert(`❌ Player ${key} has reached maximum attempts (3). Cannot move this player anymore.`);
      return;
    }
    
    // User can only drag if not admin controlled
    if (!isAdminControlled) {
      setDragging(key);
      // Store the starting position when drag begins
      if (positions[key]) {
        setDragStartPosition({ ...positions[key] });
      }
    }
  };

  const handleMouseMove = (e) => {
    if (dragging && !isAdminControlled && gameStarted) {
      const field = document.getElementById('active-field');
      if (!field) return;
      const rect = field.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      
      setPositions(prev => ({
        ...prev,
        [dragging]: {
          ...prev[dragging],
          x: Math.max(5, Math.min(95, x)),
          y: Math.max(5, Math.min(95, y))
        }
      }));
    }
  };

  const handleMouseUp = () => {
    if (dragging && !isAdminControlled) {
      // Check if player actually moved (significant movement)
      if (dragStartPosition && positions[dragging]) {
        const startPos = dragStartPosition;
        const endPos = positions[dragging];
        const distance = Math.sqrt(
          Math.pow(endPos.x - startPos.x, 2) + Math.pow(endPos.y - startPos.y, 2)
        );
        
        // If player moved more than 2% (significant movement)
        if (distance > 2) {
          console.log(`Player ${dragging} moved. Distance: ${distance.toFixed(2)}%`);
          
          // Advance to next guideline in sequential mode
          advanceToNextGuideline();
        }
      }
      
      // Validate the position when player is dropped
      validatePlayerPosition(dragging, positions[dragging]);
    }
    setDragging(null);
    setDragStartPosition(null);
  };


  const playersList = [
    { key: 'P', label: 'Pitcher', color: 'bg-emerald-500' },
    { key: 'C', label: 'Catcher', color: 'bg-blue-500' },
    { key: '1B', label: '1st Base', color: 'bg-purple-500' },
    { key: '2B', label: '2nd Base', color: 'bg-pink-500' },
    { key: '3B', label: '3rd Base', color: 'bg-orange-500' },
    { key: 'SS', label: 'Shortstop', color: 'bg-cyan-500' },
    { key: 'LF', label: 'Left Field', color: 'bg-amber-500' },
    { key: 'CF', label: 'Center Field', color: 'bg-emerald-500' },
    { key: 'RF', label: 'Right Field', color: 'bg-indigo-500' }
  ];

  return (
    <div 
      className="min-h-screen bg-gray-50"
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
    >
      {/* Browse Scenarios Modal */}
      {showBrowseModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-gray-700 rounded-lg w-full max-w-md mx-4">
            {/* Modal Header */}
            <div className="bg-emerald-600 rounded-t-lg p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center">
                  <div className="w-10 h-10 bg-emerald-500 rounded-full flex items-center justify-center mr-3">
                    <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor">
                      <circle cx="12" cy="12" r="10" opacity="0.5"/>
                      <circle cx="12" cy="12" r="6"/>
                    </svg>
                  </div>
                  <div>
                    <h2 className="text-white font-semibold">Training Scenarios</h2>
                    <p className="text-emerald-100 text-xs">{scenarios.length} defensive setups available</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowBrowseModal(false)}
                  className="text-white hover:text-gray-200"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Search Bar */}
            <div className="p-4 bg-gray-700">
              <input
                type="text"
                placeholder="Search scenarios..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-4 py-2 bg-gray-600 text-white placeholder-gray-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            {/* Scenarios List */}
            <div className="p-4 space-y-3 max-h-96 overflow-y-auto">
              {loadingScenarios ? (
                <div className="text-center text-gray-400 py-4">Loading scenarios...</div>
              ) : filteredScenarios.length === 0 ? (
                <div className="text-center text-gray-400 py-4">No scenarios found</div>
              ) : (
                filteredScenarios.map((scenario) => (
                  <div
                    key={scenario._id || scenario.name}
                    onClick={() => {
                      handleScenarioChange(scenario.name);
                      setShowBrowseModal(false);
                    }}
                    className={`relative p-4 rounded-lg cursor-pointer transition-all ${
                      scenario.name === selectedScenario
                        ? 'bg-emerald-600 text-white' 
                        : 'bg-gray-600 text-gray-200 hover:bg-gray-500'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-start flex-1">
                        <div className={`w-10 h-10 ${scenario.name === selectedScenario ? 'bg-emerald-500' : 'bg-gray-500'} rounded-full flex items-center justify-center mr-3 flex-shrink-0 text-lg`}>
                          {scenario.icon || '⚾'}
                        </div>
                        <div className="flex-1">
                          <h3 className="font-semibold text-sm mb-1">{scenario.name}</h3>
                          <p className={`text-xs ${scenario.name === selectedScenario ? 'text-emerald-100' : 'text-gray-400'}`}>
                            {scenario.description || 'No description'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center ml-3">
                        {scenario.name === selectedScenario && (
                          <span className="px-2 py-1 bg-emerald-500 text-white text-xs font-semibold rounded">
                            Active
                          </span>
                        )}
                        <svg className={`w-5 h-5 ml-2 ${scenario.name === selectedScenario ? 'text-white' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Top Header */}
      <div className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="flex items-center justify-between max-w-7xl mx-auto">
          <div className="flex items-center">
            <button 
              onClick={() => navigate('/home')}
              className="flex items-center text-gray-600 hover:text-gray-900 mr-6"
            >
              <span className="mr-2">←</span>
              <span className="text-sm font-medium">Back</span>
            </button>
            <div className="flex items-center">
              <div className="w-10 h-10 bg-emerald-500 rounded-full flex items-center justify-center mr-3">
                <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="12" cy="12" r="10" opacity="0.5"/>
                  <circle cx="12" cy="12" r="6"/>
                </svg>
              </div>
              <div>
                <h1 className="text-base font-semibold text-gray-900">Field Visualizer</h1>
                <p className="text-xs text-gray-500">Interactive training system</p>
              </div>
            </div>
          </div>
          <div className="flex items-center space-x-4">
            <button
              onClick={() => setSidebarVisible(!sidebarVisible)}
              className="flex items-center px-3 py-2 text-sm font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <svg className="w-4 h-4 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
              {sidebarVisible ? 'Hide Sidebar' : 'Show Sidebar'}
            </button>
          <div className="flex items-center">
            <span className="w-2 h-2 bg-emerald-500 rounded-full mr-2"></span>
            <span className="text-sm font-medium text-gray-900">Live Session</span>
            </div>
          </div>
        </div>
      </div>

      <div className={`mx-auto ${sidebarVisible ? 'max-w-7xl p-6' : 'max-w-none p-2'}`}>
        <div className={`grid gap-6 ${sidebarVisible ? 'grid-cols-12' : 'grid-cols-1'}`}>
          {/* Left Sidebar */}
          {sidebarVisible && (
          <div className="col-span-3 space-y-4">
            {/* Training Scenario Card */}
            <div className="bg-white rounded-lg shadow-sm p-5">
              <div className="flex items-center mb-4">
                <div className="w-10 h-10 bg-emerald-500 rounded-full flex items-center justify-center mr-3">
                  <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="12" cy="12" r="10" opacity="0.5"/>
                    <circle cx="12" cy="12" r="6"/>
                  </svg>
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-gray-900">Training Scenario</h2>
                  <p className="text-xs text-gray-500">Position your players correctly</p>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex items-center text-sm mb-2">
                    <svg className="w-4 h-4 text-emerald-500 mr-2" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                    <span className="font-medium text-gray-900">Active Scenario</span>
                  </div>
                  
                  <button 
                    onClick={() => setDropdownOpen(!dropdownOpen)}
                    className="flex items-center justify-between w-full px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 rounded"
                  >
                    <span className="flex items-center">
                      <span className="w-2 h-2 bg-emerald-500 rounded-full mr-2"></span>
                      {selectedScenario}
                    </span>
                    <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {dropdownOpen && (
                    <div className="mt-1 bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden">
                      {loadingScenarios ? (
                        <div className="px-3 py-2 text-sm text-gray-500 text-center">Loading scenarios...</div>
                      ) : scenarios.length === 0 ? (
                        <div className="px-3 py-2 text-sm text-gray-500 text-center">No scenarios available</div>
                      ) : (
                        (() => {
                          console.log('Rendering scenarios in dropdown:', scenarios);
                          return scenarios.map((scenario) => (
                          <button
                            key={scenario._id || scenario.name}
                            onClick={() => {
                              handleScenarioChange(scenario.name);
                            }}
                            className="flex items-center w-full px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
                          >
                            <span className="mr-2">{scenario.icon || '⚾'}</span>
                            <span className="w-2 h-2 bg-emerald-500 rounded-full mr-2"></span>
                            {scenario.name}
                            {scenario.name === selectedScenario && (
                              <svg className="w-4 h-4 ml-auto text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                              </svg>
                            )}
                          </button>
                          ));
                        })()
                      )}
                    </div>
                  )}
                </div>

                <button 
                  onClick={() => setShowBrowseModal(true)}
                  className="flex items-center w-full px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 rounded"
                >
                  <Menu className="w-4 h-4 mr-2" />
                  Browse All Scenarios
                </button>

                <button 
                  onClick={resetPositions}
                  className="flex items-center justify-center w-full px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 rounded border border-gray-200"
                >
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Reset Positions
                </button>
              </div>
            </div>

            {/* How to Play Card */}
            <div className="bg-white rounded-lg shadow-sm p-5">
              <h3 className="text-sm font-semibold text-gray-900 mb-4">How to Play</h3>
              <div className="space-y-3">
                <div className="flex items-start">
                  <div className="w-7 h-7 bg-emerald-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0">
                    <span className="text-emerald-600 font-semibold text-xs">1</span>
                  </div>
                  <span className="text-sm text-gray-600 pt-1">Drag players to correct field positions</span>
                </div>
                <div className="flex items-start">
                  <div className="w-7 h-7 bg-emerald-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0">
                    <span className="text-emerald-600 font-semibold text-xs">2</span>
                  </div>
                  <span className="text-sm text-gray-600 pt-1">Green glow indicates correct placement</span>
                </div>
                <div className="flex items-start">
                  <div className="w-7 h-7 bg-emerald-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0">
                    <span className="text-emerald-600 font-semibold text-xs">3</span>
                  </div>
                  <span className="text-sm text-gray-600 pt-1">Watch video clips to learn strategies</span>
                </div>
              </div>
            </div>

            {/* Player Positions Card */}
            <div className="bg-white rounded-lg shadow-sm p-5">
              <div className="flex items-center mb-4">
                <div className="w-10 h-10 bg-blue-500 rounded-full flex items-center justify-center mr-3">
                  <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                </div>
                <h2 className="text-sm font-semibold text-gray-900">Player Positions</h2>
              </div>

              <div className="space-y-2">
                {playersList.map((player) => (
                  <div key={player.key} className="flex items-center py-1">
                    <div className={`w-8 h-8 ${player.color} rounded-full flex items-center justify-center mr-3 flex-shrink-0`}>
                      <span className="text-white text-xs font-semibold">{player.key}</span>
                    </div>
                    <span className="text-sm text-gray-700">{player.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Session Stats Card */}
            <div className="bg-white rounded-lg shadow-sm p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-gray-900">Session Stats</h3>
                <span className="text-xs font-medium text-emerald-600">Live</span>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="text-center">
                  <div className="text-2xl font-bold text-emerald-600">{sessionStats.correct}</div>
                  <div className="text-xs text-gray-500 mt-1">Correct</div>
                </div>
                <div className="text-center">
                  <div className="text-2xl font-bold text-blue-600">{sessionStats.total}</div>
                  <div className="text-xs text-gray-500 mt-1">Total</div>
                </div>
                <div className="text-center">
                  <div className="text-2xl font-bold text-purple-600">{sessionStats.score}%</div>
                  <div className="text-xs text-gray-500 mt-1">Score</div>
                </div>
              </div>
            </div>
          </div>
          )}

          {/* Main Field Area */}
          <div className={sidebarVisible ? "col-span-9" : "col-span-12"}>
            <div className="bg-emerald-50 rounded-lg p-4 mb-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center">
                  <svg className="w-5 h-5 text-emerald-600 mr-2" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <h2 className="text-base font-semibold text-gray-900">Active Field</h2>
                  {isAdminControlled && (
                    <div className="ml-3 px-2 py-1 bg-orange-100 text-orange-700 text-xs font-medium rounded-full animate-pulse">
                      Admin Control
                    </div>
                  )}
                  {adminNotification && (
                    <div className="ml-3 px-2 py-1 bg-blue-100 text-blue-700 text-xs font-medium rounded-full animate-bounce">
                      {adminNotification}
                    </div>
                  )}
                </div>
                <div className="flex items-center space-x-6 text-sm">
                  <div className="flex items-center">
                    <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full mr-2"></span>
                    <span className="text-gray-600">Correct</span>
                  </div>
                  <div className="flex items-center">
                    <span className="w-2.5 h-2.5 bg-red-500 rounded-full mr-2"></span>
                    <span className="text-gray-600">Incorrect</span>
                  </div>
                  <div className="flex items-center">
                    <span className="w-2.5 h-2.5 bg-gray-400 rounded-full mr-2"></span>
                    <span className="text-gray-600">Unplaced</span>
                  </div>
                </div>
              </div>
              
              {/* Chances Counter */}
              <div className="mb-4 p-3 bg-yellow-50 rounded-lg border border-yellow-200">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-4 text-sm">
                    <div className="flex items-center">
                      <span className="text-yellow-700 font-semibold">Players with max attempts: {Object.keys(playerAttempts).filter(key => playerAttempts[key] >= 3).length}/3</span>
                      <div className="ml-2 flex space-x-1">
                        {[1, 2, 3].map((chance) => (
                          <div
                            key={chance}
                            className={`w-4 h-4 rounded-full ${
                              chance <= (3 - attemptsUsed) ? 'bg-green-500' : 'bg-red-500'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center">
                      <div className="w-4 h-4 bg-green-500 rounded-full mr-2 flex items-center justify-center">
                        <span className="text-white text-xs">✓</span>
                      </div>
                      <span className="text-gray-700">Correct</span>
                    </div>
                    <div className="flex items-center">
                      <div className="w-4 h-4 bg-red-500 rounded-full mr-2 flex items-center justify-center">
                        <span className="text-white text-xs">✗</span>
                      </div>
                      <span className="text-gray-700">Wrong</span>
                    </div>
                  </div>
                  {gameOver && (
                    <button 
                      onClick={resetPositions}
                      className="px-3 py-1 bg-red-600 text-white text-sm rounded hover:bg-red-700"
                    >
                      Try Again
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Start Game Button - Show before game starts */}
            {!gameStarted && (
              <div className="bg-white rounded-lg shadow-sm p-6 mb-4">
                <div className="text-center">
                  <div className="mb-4">
                    <h3 className="text-xl font-bold text-gray-900 mb-2">Ready to Start?</h3>
                    <p className="text-gray-600 mb-4">Click the button below to begin positioning players on the field.</p>
                  </div>
                  <button
                    onClick={() => setGameStarted(true)}
                    className="px-8 py-3 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold rounded-lg shadow-lg hover:shadow-xl transition-all transform hover:scale-105 flex items-center justify-center mx-auto gap-2"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    Start Game
                  </button>
                  <p className="text-sm text-gray-500 mt-3">⚠️ Players are locked until you start the game</p>
                </div>
              </div>
            )}

            {/* Baseball Field */}
            <div className={`bg-white rounded-lg shadow-sm ${sidebarVisible ? 'p-6' : 'p-2'} ${!gameStarted ? 'opacity-60' : ''}`}>
              <div 
                id="active-field"
                className={`relative rounded-lg overflow-hidden mx-auto ${!gameStarted ? 'pointer-events-none' : ''}`}
                style={{ 
                  height: '750px',
                  width: '1000px',
                  maxWidth: '100%',
                  backgroundImage: 'url(/images/Baseball_Field.png)',
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  backgroundRepeat: 'no-repeat',
                  backgroundColor: '#ffffff'
                }}
                ref={fieldRef}
              >

                {/* Players */}
                {Object.entries(positions).map(([key, pos]) => {
                  const validation = validationResults[key];
                  const isCorrect = validation?.isCorrect;
                  const isIncorrect = validation && !validation.isCorrect;
                  
                  return (
                    <div
                      key={key}
                      className={`absolute w-8 h-8 rounded-full flex items-center justify-center shadow-lg transition-transform select-none ${
                        dragging === key ? 'scale-110 shadow-2xl' : ''
                      } ${!gameStarted ? 'cursor-not-allowed opacity-50' : isAdminControlled ? 'cursor-not-allowed opacity-75' : (playerAttempts[key] >= 3 ? 'cursor-not-allowed opacity-50' : 'cursor-move hover:scale-110')} ${showValidation ? (isCorrect ? 'ring-4 ring-green-500' : isIncorrect ? 'ring-4 ring-red-500' : '') : ''}`}
                      style={{
                        left: `calc(${pos.x}% - 16px)`,
                        top: `calc(${pos.y}% - 16px)`,
                        zIndex: dragging === key ? 50 : 10
                      }}
                      onMouseDown={(e) => handleMouseDown(key, e)}
                    >
                      {/* Player Image */}
                      <img 
                        src={`/images/players/${key.toLowerCase()}.png`}
                        alt={`${pos.label} Player`}
                        className="w-full h-full rounded-full object-cover border-2 border-white shadow-md"
                        onError={(e) => {
                          // Fallback to colored circle if image doesn't exist
                          e.target.style.display = 'none';
                          e.target.nextSibling.style.display = 'flex';
                        }}
                      />
                      
                      {/* Fallback colored circle */}
                      <div 
                        className={`w-full h-full ${pos.color} rounded-full flex items-center justify-center text-white font-semibold text-sm border-2 border-white shadow-md`}
                        style={{ display: 'none' }}
                      >
                        {pos.label}
                      </div>
                      
                      {/* Real-time validation indicator */}
                      {validationResults[key] && (
                        <div className={`absolute -top-2 -right-2 w-6 h-6 rounded-full flex items-center justify-center text-white text-xs font-bold ${
                          isCorrect ? 'bg-green-500' : isIncorrect ? 'bg-red-500' : 'bg-gray-500'
                        }`}>
                          {isCorrect ? '✓' : isIncorrect ? '✗' : '?'}
                        </div>
                      )}
                      
                      {/* Player attempts indicator */}
                      {playerAttempts[key] > 0 && (
                        <div className={`absolute -bottom-2 -right-2 w-5 h-5 rounded-full flex items-center justify-center text-white text-xs font-bold ${
                          playerAttempts[key] >= 3 ? 'bg-red-500' : 'bg-orange-500'
                        }`}>
                          {playerAttempts[key]}
                        </div>
                      )}
                    </div>
                  );
                })}
                {/* Guidelines overlay with animation */}
                <Stage
                  width={stageSize.width}
                  height={stageSize.height}
                  className="absolute inset-0 pointer-events-none"
                  style={{ opacity: sequentialMode ? 1 : guidelineAnimation }}
                >
                  <Layer>
                    {gameStarted && guidelinesVisible && guidelineShapes.map((s, index) => {
                      const points = toPixels(s.points, fieldRef);
                      
                      // In sequential mode, only show current BLACK guideline
                      if (sequentialMode) {
                        // Check if this is the current black guideline we want to show
                        if (currentSequentialIndex >= blackGuidelines.length) {
                          return null;
                        }
                        const currentBlackGuideline = blackGuidelines[currentSequentialIndex];
                        if (!currentBlackGuideline || currentBlackGuideline.id !== s.id) {
                          return null; // Don't render other guidelines
                        }
                        // Show only current black guideline with animation
                        const strokeColor = s.stroke || '#000000';
                        if (s.type === 'arrow') {
                          // Get arrow end point for circle (last 2 points are x, y)
                          const endX = points[points.length - 2];
                          const endY = points[points.length - 1];
                          
                          // Calculate direction vector to move circle forward from arrow end
                          let circleX = endX;
                          let circleY = endY;
                          if (points.length >= 4) {
                            // Get second last point to calculate direction
                            const prevX = points[points.length - 4];
                            const prevY = points[points.length - 3];
                            // Calculate direction vector
                            const dx = endX - prevX;
                            const dy = endY - prevY;
                            // Normalize and move circle forward by 20 pixels
                            const length = Math.sqrt(dx * dx + dy * dy);
                            if (length > 0) {
                              const offset = 20; // Distance to move circle forward
                              circleX = endX + (dx / length) * offset;
                              circleY = endY + (dy / length) * offset;
                            }
                          }
                          
                          return (
                            <React.Fragment key={s.id}>
                              <KonvaArrow 
                                points={points} 
                                stroke={strokeColor} 
                                fill={strokeColor} 
                                strokeWidth={s.strokeWidth || 3} 
                                pointerLength={12} 
                                pointerWidth={12}
                                opacity={guidelineAnimation}
                                shadowBlur={guidelineAnimation > 0.5 ? 8 : 0}
                                shadowColor={strokeColor}
                              />
                              {/* Circle after arrow end point */}
                              <Circle
                                x={circleX}
                                y={circleY}
                                radius={15}
                                fill="#10b981"
                                stroke="#000000"
                                strokeWidth={3}
                                opacity={guidelineAnimation}
                                shadowBlur={guidelineAnimation > 0.5 ? 5 : 0}
                                shadowColor="#10b981"
                              />
                            </React.Fragment>
                          );
                        } else {
                          return (
                            <KonvaLine 
                              key={s.id} 
                              points={points} 
                              stroke={strokeColor} 
                              strokeWidth={s.strokeWidth || 3}
                              opacity={guidelineAnimation}
                              shadowBlur={guidelineAnimation > 0.5 ? 8 : 0}
                              shadowColor={strokeColor}
                            />
                          );
                        }
                      }
                      
                      // Initial show: All guidelines with stagger effect
                      const delay = index * 50; // Stagger animation for each shape
                      const delayedOpacity = guidelineAnimation > 0 ? Math.max(0, Math.min(1, (guidelineAnimation * 1000 - delay) / 500)) : 0;
                      
                      if (s.type === 'arrow') {
                        return (
                          <KonvaArrow 
                            key={s.id} 
                            points={points} 
                            stroke={s.stroke} 
                            fill={s.stroke} 
                            strokeWidth={s.strokeWidth || 3} 
                            pointerLength={12} 
                            pointerWidth={12}
                            opacity={delayedOpacity}
                            shadowBlur={guidelineAnimation > 0.5 ? 5 : 0}
                            shadowColor={s.stroke || '#10b981'}
                          />
                        );
                      } else {
                        return (
                          <KonvaLine 
                            key={s.id} 
                            points={points} 
                            stroke={s.stroke} 
                            strokeWidth={s.strokeWidth || 3}
                            opacity={delayedOpacity}
                            shadowBlur={guidelineAnimation > 0.5 ? 5 : 0}
                            shadowColor={s.stroke || '#10b981'}
                          />
                        );
                      }
                    })}
                  </Layer>
                </Stage>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// helper within module scope
function toPixels(percentPoints, ref) {
  const el = ref.current;
  if (!el || !percentPoints || percentPoints.length < 2) return [];
  const w = el.clientWidth || 1;
  const h = el.clientHeight || 1;
  const out = [];
  for (let i = 0; i < percentPoints.length; i += 2) {
    out.push((percentPoints[i] / 100) * w);
    out.push((percentPoints[i + 1] / 100) * h);
  }
  return out;
}

export default FieldVisualizer;