
import { useState, useEffect } from "react";
import { ArrowLeft, Users, TrendingUp, Activity, Trophy, ChevronRight, Search, Filter, RefreshCw, Link as LinkIcon, Copy, Check, Plus, Edit2, X, UserPlus, Trash2 } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { PlayerActivityTable } from "./PlayerActivityTable";
import { PerformanceSummary } from "./PerformanceSummary";
import { SuccessRateChart } from "./SuccessRateChart";
import { LeaderboardWidget } from "./LeaderboardWidget";
import { PlayerDetailModal } from "./PlayerDetailModal";
import axios from "../api/axios";
import { useAuth } from "../context/AuthContext";

export function CoachDashboard({ onBack }) {
  const [searchQuery, setSearchQuery] = useState("");
  const [filterActive, setFilterActive] = useState(null);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [players, setPlayers] = useState([]);
  const [teamStats, setTeamStats] = useState({
    totalPlayers: 0,
    activePlayers: 0,
    averageSuccessRate: 0,
    totalSessions: 0,
    totalAttempts: 0
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [newTeamName, setNewTeamName] = useState("");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [teams, setTeams] = useState([]);
  const [selectedTeamId, setSelectedTeamId] = useState(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [pendingTeamName, setPendingTeamName] = useState("");
  const [pendingCheckoutUrl, setPendingCheckoutUrl] = useState("");
  const [editingTeamId, setEditingTeamId] = useState(null);
  const [editingTeamName, setEditingTeamName] = useState("");
  const [showAddPlayerModal, setShowAddPlayerModal] = useState(false);
  const [searchPlayerQuery, setSearchPlayerQuery] = useState("");
  const [searchPlayerResults, setSearchPlayerResults] = useState([]);
  const [searchingPlayers, setSearchingPlayers] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [upgradeCheckoutUrl, setUpgradeCheckoutUrl] = useState("");
  const { user } = useAuth();

  // Fetch coach dashboard data
  const fetchStats = async () => {
    try {
      const response = await axios.get('/coach-stats/stats');
      if (response.data.success) {
        setTeamStats(response.data.data);
      }
    } catch (error) {
      console.error('Error fetching coach stats:', error);
    }
  };

  // Get registration link for selected team
  const getSelectedTeamRegistrationLink = () => {
    if (!selectedTeamId) return null;
    const selectedTeam = teams.find(t => t._id === selectedTeamId);
    if (!selectedTeam) return null;
    return `${window.location.origin}/register?token=${selectedTeam.passcode}`;
  };

  const fetchPlayers = async () => {
    try {
      // If a team is selected, fetch players for that team only
      if (selectedTeamId) {
        const response = await axios.get(`/coach-stats/teams/${selectedTeamId}/players`);
        if (response.data.success) {
          setPlayers(response.data.data.players);
        }
      } else {
        // Otherwise fetch all players (across all teams)
        const filter = filterActive === true ? 'active' : filterActive === false ? 'inactive' : '';
        const response = await axios.get(`/coach-stats/players?search=${searchQuery}&filter=${filter}`);
        if (response.data.success) {
          setPlayers(response.data.data.players);
        }
      }
    } catch (error) {
      console.error('Error fetching players:', error);
    }
  };

  const fetchTeams = async () => {
    try {
      const response = await axios.get('/coach-stats/teams');
      if (response.data.success) {
        setTeams(response.data.data.teams);
        // Auto-select first team if available and none selected
        if (response.data.data.teams.length > 0 && !selectedTeamId) {
          setSelectedTeamId(response.data.data.teams[0]._id);
        }
      }
    } catch (error) {
      console.error('Error fetching teams:', error);
    }
  };

  // Load data on mount
  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      await Promise.all([fetchStats(), fetchTeams()]);
      setLoading(false);
    };
    loadData();
  }, []);

  // Fetch players when team selection changes
  useEffect(() => {
    if (teams.length > 0 && selectedTeamId) {
      fetchPlayers();
    }
  }, [selectedTeamId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Copy registration link to clipboard
  const handleCopyLink = () => {
    const link = getSelectedTeamRegistrationLink();
    if (link) {
      navigator.clipboard.writeText(link);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  // Create new team (may require payment for additional teams)
  const handleCreateTeam = async () => {
    if (!newTeamName.trim()) {
      alert("Please enter a team name");
      return;
    }

    try {
      setCheckoutLoading(true);
      const response = await axios.post("/coach-stats/teams", {
        teamName: newTeamName.trim(),
      });

      if (response.data.success) {
        // Check if payment is required
        if (response.data.requiresPayment && response.data.checkoutUrl) {
          // Show payment confirmation modal instead of direct redirect
          setPendingTeamName(newTeamName.trim());
          setPendingCheckoutUrl(response.data.checkoutUrl);
          setShowPaymentModal(true);
          setCheckoutLoading(false);
          return;
        }

        // Team created successfully (first team or free)
        setNewTeamName("");
        await Promise.all([fetchStats(), fetchTeams()]);
        // Auto-select the newly created team
        if (response.data.data?.team?._id) {
          setSelectedTeamId(response.data.data.team._id);
        }
      } else {
        alert(response.data.message || "Failed to create team");
      }
    } catch (error) {
      console.error("Error creating team:", error);
      
      // Check if it's an individual plan limit error
      if (error.response?.status === 403 && error.response?.data?.requiresUpgrade) {
        // Show upgrade modal instead of alert
        if (error.response.data.upgradeUrl) {
          try {
            const upgradeResponse = await axios.post(error.response.data.upgradeUrl);
            if (upgradeResponse.data.success && upgradeResponse.data.checkoutUrl) {
              setUpgradeCheckoutUrl(upgradeResponse.data.checkoutUrl);
              setShowUpgradeModal(true);
            } else {
              alert("Upgrade failed. Please try again or contact support.");
            }
          } catch (upgradeError) {
            console.error("Upgrade error:", upgradeError);
            alert("Upgrade error: " + (upgradeError.response?.data?.message || upgradeError.message));
          }
        }
      } else {
        alert(
          "Error creating team: " +
            (error.response?.data?.message || error.message)
        );
      }
    } finally {
      setCheckoutLoading(false);
    }
  };

  // Handle proceed to payment
  const handleProceedToPayment = () => {
    if (pendingCheckoutUrl) {
      window.location.href = pendingCheckoutUrl;
    }
  };

  // Handle cancel payment
  const handleCancelPayment = () => {
    setShowPaymentModal(false);
    setPendingTeamName("");
    setPendingCheckoutUrl("");
  };

  // Refresh players when search or filter changes (debounced)
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      fetchPlayers();
    }, 300); // Debounce search by 300ms
    
    return () => clearTimeout(timeoutId);
  }, [searchQuery, filterActive]);

  // Refresh data
  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchStats(), fetchTeams(), fetchPlayers()]);
    setRefreshing(false);
  };

  // Update team name
  const handleUpdateTeamName = async (teamId) => {
    if (!editingTeamName.trim()) {
      alert("Team name cannot be empty");
      return;
    }

    try {
      const response = await axios.put(`/coach-stats/teams/${teamId}`, {
        name: editingTeamName.trim(),
      });

      if (response.data.success) {
        setEditingTeamId(null);
        setEditingTeamName("");
        await fetchTeams(); // Refresh teams list
      } else {
        alert(response.data.message || "Failed to update team name");
      }
    } catch (error) {
      console.error("Error updating team name:", error);
      alert("Error updating team name: " + (error.response?.data?.message || error.message));
    }
  };

  // Remove player from team
  const handleRemovePlayer = async (playerId, playerName) => {
    if (!selectedTeamId) {
      alert("Please select a team first");
      return;
    }

    if (!window.confirm(`Are you sure you want to remove ${playerName} from this team?`)) {
      return;
    }

    try {
      const response = await axios.delete(`/coach-stats/teams/${selectedTeamId}/players/${playerId}`);
      if (response.data.success) {
        await fetchPlayers(); // Refresh players list
        await fetchTeams(); // Refresh teams to update player count
      } else {
        alert(response.data.message || "Failed to remove player");
      }
    } catch (error) {
      console.error("Error removing player:", error);
      alert("Error removing player: " + (error.response?.data?.message || error.message));
    }
  };

  // Search players for adding to team
  const handleSearchPlayers = async (query) => {
    setSearchPlayerQuery(query);
    if (!query.trim()) {
      setSearchPlayerResults([]);
      return;
    }

    setSearchingPlayers(true);
    try {
      const response = await axios.get(`/coach-stats/search-players?query=${encodeURIComponent(query)}`);
      if (response.data.success) {
        setSearchPlayerResults(response.data.data.players || []);
      }
    } catch (error) {
      console.error("Error searching players:", error);
      setSearchPlayerResults([]);
    } finally {
      setSearchingPlayers(false);
    }
  };

  // Add player to team
  const handleAddPlayer = async (playerId) => {
    if (!selectedTeamId) {
      alert("Please select a team first");
      return;
    }

    try {
      const response = await axios.post(`/coach-stats/teams/${selectedTeamId}/players/${playerId}`);
      if (response.data.success) {
        setShowAddPlayerModal(false);
        setSearchPlayerQuery("");
        setSearchPlayerResults([]);
        await fetchPlayers(); // Refresh players list
        await fetchTeams(); // Refresh teams to update player count
      } else {
        alert(response.data.message || "Failed to add player");
      }
    } catch (error) {
      console.error("Error adding player:", error);
      alert("Error adding player: " + (error.response?.data?.message || error.message));
    }
  };

  // Filter players based on search and active status (client-side for instant filtering)
  const filteredPlayers = players.filter((player) => {
    const matchesSearch = 
      player.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      player.email.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesSearch;
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-green-50/30 to-blue-50/30 tech-grid">
      {/* Animated background elements */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-20 left-20 w-72 h-72 bg-green-500/5 rounded-full blur-3xl animate-float" />
        <div className="absolute bottom-20 right-20 w-96 h-96 bg-blue-500/5 rounded-full blur-3xl animate-float" style={{ animationDelay: "1s" }} />
      </div>

      {/* Header */}
      <header className="relative border-b border-white/20 glass-panel shadow-lg">
        <div className="container mx-auto px-4 md:px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button
                onClick={onBack}
                className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-all hover:gap-3 group"
              >
                <ArrowLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
                <span>Back</span>
              </button>
              <div className="w-px h-6 bg-border" />
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center shadow-lg shadow-green-500/30">
                  <Users className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h1 className="font-bold text-foreground">Coach Dashboard</h1>
                  <p className="text-sm text-muted-foreground">Monitor player progress and performance</p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <Button
                onClick={handleRefresh}
                disabled={refreshing}
                variant="outline"
                size="sm"
                className="flex items-center gap-2"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              <div className="relative w-2 h-2">
                <div className="absolute inset-0 w-2 h-2 rounded-full bg-green-500 animate-ping" />
              </div>
              <span className="text-sm font-medium text-foreground">Live Data</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative container mx-auto px-4 md:px-6 py-6 md:py-8">
        {loading ? (
          <div className="text-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500 mx-auto"></div>
            <p className="text-sm text-muted-foreground mt-4">Loading dashboard data...</p>
          </div>
        ) : (
          <>
            {/* Teams Management Card */}
            <div className="glass-panel rounded-3xl shadow-xl border border-white/30 overflow-hidden mb-6 bg-gradient-to-r from-green-500/10 to-blue-500/10">
              <div className="p-6">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center shadow-lg shadow-blue-500/30">
                      <Users className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <h2 className="font-semibold text-foreground">Teams Management</h2>
                      <p className="text-sm text-muted-foreground">Create teams and manage players</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="New team name"
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                      className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500 bg-white/80"
                    />
                    <Button
                      size="sm"
                      className="bg-green-600 hover:bg-green-700 flex items-center gap-2"
                      onClick={handleCreateTeam}
                      disabled={checkoutLoading || !newTeamName.trim()}
                    >
                      <Plus className="w-4 h-4" />
                      {checkoutLoading ? "Creating..." : "Create Team"}
                    </Button>
                  </div>
                </div>

                {/* Teams List */}
                {teams.length > 0 ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {teams.map((team) => {
                        const isSelected = selectedTeamId === team._id;
                        const registrationUrl = `${window.location.origin}/register?token=${team.passcode}`;
                        return (
                          <div
                            key={team._id}
                            onClick={() => !editingTeamId && setSelectedTeamId(team._id)}
                            className={`p-4 rounded-xl border-2 cursor-pointer transition-all group ${
                              isSelected
                                ? 'border-green-500 bg-green-50/50 shadow-lg'
                                : 'border-white/30 bg-white/30 hover:border-green-300 hover:bg-green-50/30'
                            }`}
                          >
                            <div className="flex items-start justify-between mb-2">
                              {editingTeamId === team._id ? (
                                <div className="flex items-center gap-2 flex-1">
                                  <input
                                    type="text"
                                    value={editingTeamName}
                                    onChange={(e) => setEditingTeamName(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        handleUpdateTeamName(team._id);
                                      } else if (e.key === 'Escape') {
                                        setEditingTeamId(null);
                                        setEditingTeamName("");
                                      }
                                    }}
                                    className="flex-1 px-2 py-1 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-green-500 bg-white"
                                    autoFocus
                                  />
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUpdateTeamName(team._id);
                                    }}
                                    className="p-1 text-green-600 hover:bg-green-100 rounded"
                                  >
                                    <Check className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingTeamId(null);
                                      setEditingTeamName("");
                                    }}
                                    className="p-1 text-red-600 hover:bg-red-100 rounded"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <h3 className="font-semibold text-foreground flex-1">{team.name}</h3>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingTeamId(team._id);
                                      setEditingTeamName(team.name);
                                    }}
                                    className="p-1 text-gray-600 hover:bg-gray-100 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                                    title="Edit team name"
                                  >
                                    <Edit2 className="w-4 h-4" />
                                  </button>
                                  {isSelected && (
                                    <div className="w-2 h-2 rounded-full bg-green-500 ml-2"></div>
                                  )}
                                </>
                              )}
                            </div>
                            <div className="space-y-1 text-sm">
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">Players:</span>
                                <span className="font-medium text-foreground">
                                  {team.currentSeats}/{team.maxSeats}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">Passcode:</span>
                                <span className="font-mono font-medium text-foreground">{team.passcode}</span>
                              </div>
                              <div className="pt-2 mt-2 border-t border-white/20">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigator.clipboard.writeText(registrationUrl);
                                    setLinkCopied(true);
                                    setTimeout(() => setLinkCopied(false), 2000);
                                  }}
                                  className="w-full text-xs bg-blue-500/20 hover:bg-blue-500/30 text-blue-700 py-1.5 rounded-lg transition flex items-center justify-center gap-1"
                                >
                                  <LinkIcon className="w-3 h-3" />
                                  {linkCopied ? 'Copied!' : 'Copy Link'}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <Users className="w-12 h-12 text-muted-foreground mx-auto mb-3 opacity-50" />
                    <p className="text-sm text-muted-foreground">No teams yet. Create your first team above.</p>
                  </div>
                )}
              </div>
            </div>

            {/* Performance Summary Cards */}
            <PerformanceSummary stats={teamStats} />

        {/* Charts and Analytics Row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          {/* Success Rate Trend Chart */}
          <div className="lg:col-span-2">
            <SuccessRateChart />
          </div>

          {/* Leaderboard */}
          <div className="lg:col-span-1">
            <LeaderboardWidget 
              players={players}
              onViewPlayer={(player) => setSelectedPlayer(player)}
            />
          </div>
        </div>

        {/* Player Activity Section */}
        <div className="glass-panel rounded-3xl shadow-xl border border-white/30 overflow-hidden">
          {/* Section Header */}
          <div className="p-6 border-b border-white/20 bg-gradient-to-r from-green-500/10 to-blue-500/10">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-green-500 to-green-600 flex items-center justify-center shadow-lg shadow-green-500/30">
                  <Activity className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h2 className="font-semibold text-foreground">
                    {selectedTeamId 
                      ? `Players - ${teams.find(t => t._id === selectedTeamId)?.name || 'Selected Team'}`
                      : 'All Players'}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {filteredPlayers.length} player{filteredPlayers.length !== 1 ? "s" : ""}
                    {selectedTeamId && ` in this team`}
                  </p>
                </div>
              </div>

              {/* Search and Filters */}
              <div className="flex flex-col sm:flex-row gap-3">
                {selectedTeamId && (
                  <Button
                    size="sm"
                    onClick={() => setShowAddPlayerModal(true)}
                    className="bg-green-600 hover:bg-green-700 flex items-center gap-2"
                  >
                    <UserPlus className="w-4 h-4" />
                    Add Player
                  </Button>
                )}
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    type="text"
                    placeholder="Search players..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-10 w-full sm:w-64 bg-white/50 border-white/30"
                  />
                </div>

                <div className="flex gap-2">
                  <Button
                    variant={filterActive === true ? "default" : "outline"}
                    size="sm"
                    onClick={() => setFilterActive(filterActive === true ? null : true)}
                    className={filterActive === true ? "bg-green-600 hover:bg-green-700" : ""}
                  >
                    Active
                  </Button>
                  <Button
                    variant={filterActive === false ? "default" : "outline"}
                    size="sm"
                    onClick={() => setFilterActive(filterActive === false ? null : false)}
                    className={filterActive === false ? "bg-green-600 hover:bg-green-700" : ""}
                  >
                    Inactive
                  </Button>
                  {filterActive !== null && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setFilterActive(null)}
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Player Table */}
          {loading ? (
            <div className="text-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500 mx-auto"></div>
              <p className="text-sm text-muted-foreground mt-4">Loading players...</p>
            </div>
          ) : (
            <PlayerActivityTable
              players={filteredPlayers}
              onViewPlayer={(player) => setSelectedPlayer(player)}
              onRemovePlayer={selectedTeamId ? handleRemovePlayer : null}
              showRemoveButton={!!selectedTeamId}
            />
          )}
        </div>
          </>
        )}
      </main>

      {/* Player Detail Modal */}
      {selectedPlayer && (
        <PlayerDetailModal
          player={selectedPlayer}
          onClose={() => {
            setSelectedPlayer(null);
            // Refresh player data when modal is closed
            fetchPlayers();
            fetchStats();
          }}
        />
      )}

      {/* Add Player Modal */}
      {showAddPlayerModal && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 animate-fade-in"
            onClick={() => {
              setShowAddPlayerModal(false);
              setSearchPlayerQuery("");
              setSearchPlayerResults([]);
            }}
          />

          {/* Modal */}
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
            <div
              className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-gray-200 pointer-events-auto animate-scale-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-2xl font-bold text-gray-900">Add Player to Team</h2>
                  <button
                    onClick={() => {
                      setShowAddPlayerModal(false);
                      setSearchPlayerQuery("");
                      setSearchPlayerResults([]);
                    }}
                    className="text-gray-400 hover:text-gray-600"
                  >
                    <X className="w-6 h-6" />
                  </button>
                </div>

                <div className="mb-4">
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Search by username or email
                  </label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      type="text"
                      placeholder="Enter username or email..."
                      value={searchPlayerQuery}
                      onChange={(e) => handleSearchPlayers(e.target.value)}
                      className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                    />
                  </div>
                </div>

                {searchingPlayers && (
                  <div className="text-center py-4">
                    <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-green-500 mx-auto"></div>
                  </div>
                )}

                {searchPlayerResults.length > 0 && (
                  <div className="max-h-64 overflow-y-auto border border-gray-200 rounded-lg">
                    {searchPlayerResults.map((player) => (
                      <div
                        key={player._id}
                        className="p-3 border-b border-gray-100 hover:bg-gray-50 flex items-center justify-between"
                      >
                        <div>
                          <p className="font-medium text-gray-900">{player.username}</p>
                          <p className="text-sm text-gray-500">{player.email}</p>
                        </div>
                        <Button
                          size="sm"
                          onClick={() => handleAddPlayer(player._id)}
                          className="bg-green-600 hover:bg-green-700"
                        >
                          Add
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {searchPlayerQuery && !searchingPlayers && searchPlayerResults.length === 0 && (
                  <div className="text-center py-8 text-gray-500">
                    <p>No players found</p>
                  </div>
                )}

                {!searchPlayerQuery && (
                  <div className="text-center py-8 text-gray-500">
                    <p>Start typing to search for players</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Upgrade to Organization Modal */}
      {showUpgradeModal && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 animate-fade-in"
            onClick={() => {
              setShowUpgradeModal(false);
              setUpgradeCheckoutUrl("");
            }}
          />

          {/* Modal */}
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
            <div
              className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-gray-200 pointer-events-auto animate-scale-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-6">
                <div className="flex items-center justify-center mb-4">
                  <div className="w-16 h-16 rounded-full bg-blue-100 flex items-center justify-center">
                    <Users className="w-8 h-8 text-blue-600" />
                  </div>
                </div>
                
                <h2 className="text-2xl font-bold text-gray-900 text-center mb-3">
                  Upgrade to Organization Plan
                </h2>
                
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-4">
                  <p className="text-gray-700 text-center">
                    You cannot create another team with Individual plan. To create multiple teams, upgrade to Organization plan.
                  </p>
                </div>

                <div className="bg-gray-50 rounded-lg p-4 mb-6">
                  <h3 className="font-semibold text-gray-900 mb-3">Organization Package Features:</h3>
                  <ul className="space-y-2 text-sm text-gray-700">
                    <li className="flex items-start gap-2">
                      <span className="text-green-600 font-bold">✓</span>
                      <span>Create unlimited teams</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-green-600 font-bold">✓</span>
                      <span>Each additional team: <span className="font-semibold">$249</span> (one-time payment)</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-green-600 font-bold">✓</span>
                      <span>Monthly subscription: <span className="font-semibold">$249 × team count</span> (from 2nd month)</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-green-600 font-bold">✓</span>
                      <span>First month: <span className="font-semibold">$299</span> (includes 1 team)</span>
                    </li>
                  </ul>
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowUpgradeModal(false);
                      setUpgradeCheckoutUrl("");
                    }}
                    className="flex-1 px-4 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-lg transition"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      if (upgradeCheckoutUrl) {
                        window.location.href = upgradeCheckoutUrl;
                      }
                    }}
                    className="flex-1 px-4 py-3 bg-green-600 hover:bg-green-700 text-white font-semibold rounded-lg transition"
                  >
                    Upgrade Now
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Payment Confirmation Modal */}
      {showPaymentModal && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 animate-fade-in"
            onClick={handleCancelPayment}
          />

          {/* Modal */}
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
            <div
              className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-gray-200 pointer-events-auto animate-scale-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-6">
                <div className="flex items-center justify-center mb-4">
                  <div className="w-16 h-16 rounded-full bg-orange-100 flex items-center justify-center">
                    <span className="text-3xl">💰</span>
                  </div>
                </div>
                
                <h2 className="text-2xl font-bold text-gray-900 text-center mb-3">
                  Additional Team Payment Required
                </h2>
                
                <div className="bg-orange-50 border border-orange-200 rounded-lg p-4 mb-6">
                  <p className="text-gray-700 text-center mb-2">
                    <span className="font-semibold">Team Name:</span> {pendingTeamName}
                  </p>
                  <p className="text-gray-600 text-center text-sm">
                    To create an additional team, you need to pay <span className="font-bold text-orange-600">$249</span> (one-time payment).
                  </p>
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={handleCancelPayment}
                    className="flex-1 px-4 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-lg transition"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleProceedToPayment}
                    className="flex-1 px-4 py-3 bg-green-600 hover:bg-green-700 text-white font-semibold rounded-lg transition"
                  >
                    Proceed to Payment
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
