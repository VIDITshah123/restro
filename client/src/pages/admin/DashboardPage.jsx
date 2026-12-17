import { useState, useEffect } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import api from '../../api';
import { motion } from 'framer-motion';
import { IndianRupee, ShoppingBag, TrendingUp, Sparkles, Lock, AlertTriangle } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import SafeChartContainer from '../../components/common/SafeChartContainer';

const StatCard = ({ label, value, prefix, icon: Icon, delay, glowColor, locked = false }) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ delay }}
    className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-6 relative overflow-hidden"
    style={{ boxShadow: `0 0 40px ${glowColor}` }}
  >
    <div className="absolute inset-0 rounded-2xl" style={{ background: `radial-gradient(ellipse at top left, ${glowColor} 0%, transparent 60%)` }} />
    <div className="relative z-10">
      <div className="flex items-center justify-between mb-4">
        <span className="text-xs text-gray-500 uppercase tracking-widest font-bold">{label}</span>
        <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center">
          {locked ? <Lock size={16} className="text-amber-400" strokeWidth={1.75} /> : <Icon size={18} className="text-amber-500" strokeWidth={1.5} />}
        </div>
      </div>
      {locked ? (
        <div className="flex items-center gap-2 text-amber-300/90">
          <span className="text-lg font-black tracking-tight">Locked</span>
          <span className="text-[11px] text-gray-500 font-medium">Add pending cost prices</span>
        </div>
      ) : (
        <p className="text-3xl font-black text-gray-100 tracking-tight">
          {prefix}{typeof value === 'number' ? value.toLocaleString('en-IN') : value}
        </p>
      )}
    </div>
  </motion.div>
);

const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-3 shadow-xl">
        <p className="text-xs text-amber-500 font-bold mb-1 uppercase tracking-wider">{label}</p>
        <p className="text-lg font-black text-gray-100">{payload[0].value} orders</p>
      </div>
    );
  }
  return null;
};

const DashboardPage = () => {
  const outletContext = useOutletContext() || {};
  const [stats, setStats] = useState({ totalOrders: 0, revenue: 0, avgOrderValue: 0 });
  const [costStatus, setCostStatus] = useState(
    outletContext.costPriceStatus || { reportsUnlocked: true, pendingCount: 0 }
  );
  const [peakHours, setPeakHours] = useState(() => new Array(24).fill(0));
  const [peakMeta, setPeakMeta] = useState({ hasData: false, sampleOrders: 0 });

  useEffect(() => {
    if (outletContext.costPriceStatus) {
      setCostStatus(outletContext.costPriceStatus);
    }
  }, [outletContext.costPriceStatus]);

  useEffect(() => {
    let isMounted = true;

    const fetchStats = async () => {
      try {
        const statsRes = await api.get('/analytics/comprehensive');
        const payload = statsRes.data?.data || {};
        const todayData = payload.todaySummary || { totalOrders: 0, revenue: 0 };
        if (isMounted) {
          if (payload.costPriceStatus) {
            setCostStatus(payload.costPriceStatus);
          }
          const totalOrders = todayData.totalOrders || 0;
          const revenue = todayData.revenue || 0;
          setStats({
            totalOrders,
            revenue,
            avgOrderValue: totalOrders > 0 ? parseFloat((revenue / totalOrders).toFixed(2)) : 0
          });
        }
      } catch (err) {
        console.warn('Dashboard stats fetch failed or unauthenticated:', err.message);
      }
    };

    const fetchPeakHours = async () => {
      try {
        const peakRes = await api.get('/ai/peak-hours');
        if (isMounted) {
          const vol = Array.isArray(peakRes.data?.hourlyVolume) ? peakRes.data.hourlyVolume : new Array(24).fill(0);
          const hasAnyNonZero = vol.some(v => typeof v === 'number' && v > 0);
          setPeakHours(vol);
          setPeakMeta({
            hasData: Boolean(peakRes.data?.hasData ?? hasAnyNonZero),
            sampleOrders: peakRes.data?.sampleOrders || 0
          });
        }
      } catch {
        if (isMounted) {
          setPeakHours(new Array(24).fill(0));
          setPeakMeta({ hasData: false, sampleOrders: 0 });
        }
      }
    };

    fetchStats();
    fetchPeakHours();

    const handleCostUpdate = () => fetchStats();
    window.addEventListener('costStatusUpdated', handleCostUpdate);

    return () => {
      isMounted = false;
      window.removeEventListener('costStatusUpdated', handleCostUpdate);
    };
  }, []);

  const revenueLocked = costStatus?.reportsUnlocked === false || Number(costStatus?.pendingCount || 0) > 0;

  const safePeakHours = Array.isArray(peakHours) && peakHours.length > 0 ? peakHours : new Array(24).fill(0);

  const chartData = safePeakHours.map((vol, hour) => ({
    time: `${String(hour).padStart(2, '0')}:00`,
    Orders: typeof vol === 'number' && !isNaN(vol) ? parseFloat(vol.toFixed(1)) : 0
  }));

  return (
    <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] text-gray-200">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-6 sm:mb-8">
        <h1 className="text-2xl sm:text-3xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight">
          Dashboard
        </h1>
        <p className="text-gray-500 text-sm mt-1 font-medium uppercase tracking-widest">Today's overview</p>
      </motion.div>

      {/* Pending Cost Price Notice */}
      {revenueLocked && (
        <div className="mb-6 bg-amber-500/10 border border-amber-500/25 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-amber-100">
              <strong className="font-bold">Revenue &amp; Profit Reports Locked:</strong>{' '}
              First add the cost price of{' '}
              <strong>{costStatus?.pendingCount || 0} pending item(s)</strong>{' '}
              to unlock revenue, avg order value, and profit analytics.
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/admin/analytics"
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider"
            >
              Add Pending Costs
            </Link>
            <Link
              to="/admin/menu?filter=missing_cost"
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 font-bold text-xs"
            >
              Open Menu
            </Link>
          </div>
        </div>
      )}

      {/* Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-8">
        <StatCard label="Total Revenue"       value={stats?.revenue ?? 0}       prefix="₹" icon={IndianRupee} delay={0}    glowColor="rgba(251,191,36,0.04)" locked={revenueLocked} />
        <StatCard label="Total Orders"        value={stats?.totalOrders ?? 0}   prefix=""  icon={ShoppingBag}  delay={0.1}  glowColor="rgba(139,92,246,0.04)" />
        <StatCard label="Avg. Order Value"    value={stats?.avgOrderValue ?? 0} prefix="₹" icon={TrendingUp}   delay={0.2}  glowColor="rgba(34,197,94,0.04)"  locked={revenueLocked} />
      </div>

      {/* Peak Hours Chart */}
      <motion.div
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
        className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-6"
      >
        <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
          <div>
            <h3 className="text-lg font-serif font-black text-gray-100 tracking-wide">Predicted Peak Hours</h3>
            <p className="text-xs text-gray-500 mt-0.5 uppercase tracking-widest">
              {peakMeta.hasData
                ? `Real-time AI forecast (${peakMeta.sampleOrders} orders analyzed)`
                : 'Real-time AI forecast — awaiting order history'}
            </p>
          </div>
          <span className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-full font-bold uppercase tracking-wider">
            <Sparkles size={12} />
            AI Forecast
          </span>
        </div>
        <div className="h-72 w-full min-w-0" style={{ minHeight: 288 }}>
          {peakMeta.hasData ? (
            <SafeChartContainer height={288}>
              <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorOrders" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#f59e0b" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="time" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#4b5563' }} minTickGap={20} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#4b5563' }} />
                <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'rgba(251,191,36,0.2)', strokeWidth: 1 }} />
                <Area type="monotone" dataKey="Orders" stroke="#f59e0b" strokeWidth={2.5} fillOpacity={1} fill="url(#colorOrders)" dot={false} />
              </AreaChart>
            </SafeChartContainer>
          ) : (
            <div className="h-full flex items-center justify-center border border-dashed border-white/10 rounded-xl bg-black/20 px-4">
              <div className="text-center max-w-md">
                <Sparkles size={32} className="text-amber-500/35 mx-auto mb-3" />
                <p className="text-gray-300 text-sm font-bold">No Order History Yet</p>
                <p className="text-gray-500 text-xs mt-1">
                  Peak hour predictions are computed strictly from real-time orders. Place orders to populate your forecast.
                </p>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default DashboardPage;
