import { useState, useEffect } from "react";
import { TrendingUp } from "lucide-react";
import axios from "../api/axios";

// Fallback data if API fails
const fallbackData = [
  { week: "Week 1", successRate: 0, attempts: 0 },
  { week: "Week 2", successRate: 0, attempts: 0 },
  { week: "Week 3", successRate: 0, attempts: 0 },
  { week: "Week 4", successRate: 0, attempts: 0 },
  { week: "Week 5", successRate: 0, attempts: 0 },
  { week: "Week 6", successRate: 0, attempts: 0 },
  { week: "Week 7", successRate: 0, attempts: 0 },
  { week: "Week 8", successRate: 0, attempts: 0 },
];

export function SuccessRateChart() {
  const [weeklyData, setWeeklyData] = useState(fallbackData);
  const [currentRate, setCurrentRate] = useState(0);
  const [change, setChange] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchTrends = async () => {
      try {
        setLoading(true);
        const response = await axios.get('/coach-stats/weekly-trends');
        console.log('📊 Weekly trends response:', response.data);
        if (response.data.success && response.data.data) {
          const data = response.data.data.weeklyData || fallbackData;
          console.log('📊 Setting weekly data:', data);
          setWeeklyData(data);
          setCurrentRate(response.data.data.currentRate || 0);
          setChange(response.data.data.change || 0);
        } else {
          console.warn('⚠️ Invalid response format:', response.data);
          setWeeklyData(fallbackData);
        }
      } catch (error) {
        console.error('❌ Error fetching weekly trends:', error);
        // Use fallback data on error
        setWeeklyData(fallbackData);
      } finally {
        setLoading(false);
      }
    };

    fetchTrends();
  }, []);

  // Calculate chart dimensions
  const maxRate = Math.max(...weeklyData.map(d => d.successRate || 0), 100);
  const minRate = Math.min(...weeklyData.map(d => d.successRate || 0), 0);
  const range = maxRate - minRate || 1; // Avoid division by zero

  console.log('📊 Chart calculation:', { 
    weeklyData, 
    maxRate, 
    minRate, 
    range,
    currentRate,
    change 
  });

  return (
    <div className="glass-panel rounded-3xl p-6 border border-white/30 shadow-xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-green-500 to-green-600 flex items-center justify-center shadow-lg shadow-green-500/30">
            <TrendingUp className="w-5 h-5 text-white" />
          </div>
          <div>
            <h3 className="font-semibold text-foreground">Success Rate Trend</h3>
            <p className="text-sm text-muted-foreground">Weekly performance over last 8 weeks</p>
          </div>
        </div>

        {/* Stats summary */}
        <div className="hidden md:flex items-center gap-4">
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Current</p>
            <p className="text-lg font-bold text-green-600">
              {loading ? '...' : `${currentRate}%`}
            </p>
          </div>
          <div className="w-px h-8 bg-border" />
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Change</p>
            <p className={`text-lg font-bold ${change >= 0 ? 'text-green-600' : 'text-red-600'}`}>
              {loading ? '...' : `${change >= 0 ? '+' : ''}${change}%`}
            </p>
          </div>
        </div>
      </div>

      {/* Simple Chart */}
      <div className="h-64 relative">
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500"></div>
          </div>
        ) : (
          <div className="absolute inset-0 flex items-end justify-between px-4 pb-8">
            {weeklyData.map((data, index) => {
              // Calculate height percentage (0-100% of chart height)
              const successRate = data.successRate || 0;
              const attempts = data.attempts || 0;
              
              // Calculate height based on success rate
              let height = 0;
              if (range > 0) {
                height = ((successRate - minRate) / range) * 100;
              } else if (successRate > 0) {
                height = 10; // If all same but non-zero, show 10%
              }
              
              // Ensure minimum visible height for bars with data (attempts > 0)
              const minVisibleHeight = attempts > 0 ? 5 : 0; // At least 5% if has attempts
              const finalHeight = Math.max(height, minVisibleHeight);
              
              return (
                <div key={index} className="flex flex-col items-center gap-2 flex-1">
                  <div className="relative group w-full flex justify-center h-full">
                    {finalHeight > 0 && (
                      <div 
                        className="w-8 bg-gradient-to-t from-green-500 to-green-400 rounded-t-lg transition-all duration-300 hover:from-green-600 hover:to-green-500"
                        style={{ 
                          height: `${finalHeight}%`,
                          minHeight: '4px' // Minimum 4px for visibility
                        }}
                      />
                    )}
                    {finalHeight === 0 && attempts === 0 && (
                      <div 
                        className="w-8 bg-gray-200 rounded-t-lg opacity-30"
                        style={{ height: '2px' }}
                      />
                    )}
                    <div className="absolute -top-8 left-1/2 transform -translate-x-1/2 bg-gray-800 text-white text-xs px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-10 pointer-events-none">
                      {successRate}% ({attempts} attempts)
                    </div>
                  </div>
                  <span className="text-xs text-muted-foreground font-medium">
                    W{index + 1}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        
        {/* Y-axis labels */}
        <div className="absolute left-0 top-0 h-full flex flex-col justify-between py-8">
          <span className="text-xs text-muted-foreground">100%</span>
          <span className="text-xs text-muted-foreground">80%</span>
          <span className="text-xs text-muted-foreground">60%</span>
        </div>
      </div>

      {/* Footer legend */}
      <div className="flex items-center justify-center gap-6 mt-4 pt-4 border-t border-white/20">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-green-500" />
          <span className="text-xs text-muted-foreground">Success Rate</span>
        </div>
        <div className="flex items-center gap-2">
          <TrendingUp className={`w-4 h-4 ${change >= 0 ? 'text-green-600' : 'text-red-600 rotate-180'}`} />
          <span className={`text-xs font-medium ${change >= 0 ? 'text-green-600' : 'text-red-600'}`}>
            {change >= 0 ? 'Improving' : 'Declining'} trend
          </span>
        </div>
      </div>
    </div>
  );
}
