import { useState, useEffect, useCallback, Fragment } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import api from '../../api';
import { motion, AnimatePresence } from 'framer-motion';
import { io } from 'socket.io-client';
import {
  IndianRupee, ShoppingBag, TrendingUp, Sparkles, AlertTriangle,
  Plus, Globe, Monitor, Grid, Wallet, BellRing, ChevronDown, ChevronRight,
  Clock, Utensils
} from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import SafeChartContainer from '../../components/common/SafeChartContainer';
import PlaceOrderModal from '../../components/admin/PlaceOrderModal';

const StatCard = ({ label, value, prefix, icon: Icon, delay, glowColor }) => (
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
          <Icon size={18} className="text-amber-500" strokeWidth={1.5} />
        </div>
      </div>
      <p className="text-3xl font-black text-gray-100 tracking-tight">
        {prefix}{typeof value === 'number' ? value.toLocaleString('en-IN') : value}
      </p>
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

  // Operations Command Center state
  const [activeKots, setActiveKots] = useState([]);
  const [kdsStations, setKdsStations] = useState([]);
  const [tablesSummary, setTablesSummary] = useState({ total: 0, occupied: 0, pendingBills: 0 });
  const [shiftInfo, setShiftInfo] = useState(null);
  const [storeInfo, setStoreInfo] = useState({ storeClosed: false, storeClosingTime: '04:00' });
  const [activeReportsCount, setActiveReportsCount] = useState(0);

  // KDS Bifurcation interactive drawer/panel
  const [showKdsBifurcation, setShowKdsBifurcation] = useState(false);
  const [expandedStation, setExpandedStation] = useState(null);

  // Place Order Modal right from Dashboard
  const [isPlaceOrderOpen, setIsPlaceOrderOpen] = useState(false);
  const [orderModalMode, setOrderModalMode] = useState('dine_in');

  useEffect(() => {
    if (outletContext.costPriceStatus) {
      setCostStatus(outletContext.costPriceStatus);
    }
  }, [outletContext.costPriceStatus]);

  const fetchOperationsSnapshot = useCallback(async () => {
    try {
      const [kotRes, stRes, tblRes, billRes, shiftRes, cfgRes, repRes] = await Promise.all([
        api.get('/kot').catch(() => null),
        api.get('/kds/stations-list').catch(() => null),
        api.get('/tables').catch(() => null),
        api.get('/billing/pending').catch(() => null),
        api.get('/shifts/current').catch(() => null),
        api.get('/settings').catch(() => null),
        api.get('/reports/active').catch(() => null)
      ]);
      if (Array.isArray(kotRes?.data?.data)) setActiveKots(kotRes.data.data);
      if (Array.isArray(stRes?.data?.data)) setKdsStations(stRes.data.data);

      const tblList = (tblRes?.data?.data || []).filter(t => t.id !== 9991 && t.id !== 9992 && !t.merged_with_id);
      const occupied = tblList.filter(t => t.status === 'occupied' || t.is_occupied).length;
      const pendingBills = Array.isArray(billRes?.data?.data) ? billRes.data.data.length : 0;
      setTablesSummary({ total: tblList.length, occupied, pendingBills });

      setShiftInfo(shiftRes?.data?.data || null);
      if (cfgRes?.data?.data) {
        setStoreInfo({
          storeClosed: Boolean(cfgRes.data.data.storeClosed),
          storeClosingTime: cfgRes.data.data.storeClosingTime || '04:00'
        });
      }
      if (Array.isArray(repRes?.data?.data)) setActiveReportsCount(repRes.data.data.length);
    } catch (err) {
      console.warn('Dashboard operations snapshot warning:', err.message);
    }
  }, []);

  const fetchStatsAndForecast = useCallback(async () => {
    try {
      const statsRes = await api.get('/analytics/comprehensive');
      const payload = statsRes.data?.data || {};
      const todayData = payload.todaySummary || { totalOrders: 0, revenue: 0 };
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
    } catch (err) {
      console.warn('Dashboard stats fetch failed or unauthenticated:', err.message);
    }

    try {
      const peakRes = await api.get('/ai/peak-hours');
      const vol = Array.isArray(peakRes.data?.hourlyVolume) ? peakRes.data.hourlyVolume : new Array(24).fill(0);
      const hasAnyNonZero = vol.some(v => typeof v === 'number' && v > 0);
      setPeakHours(vol);
      setPeakMeta({
        hasData: Boolean(peakRes.data?.hasData ?? hasAnyNonZero),
        sampleOrders: peakRes.data?.sampleOrders || 0
      });
    } catch {
      setPeakHours(new Array(24).fill(0));
      setPeakMeta({ hasData: false, sampleOrders: 0 });
    }
  }, []);

  useEffect(() => {
    fetchStatsAndForecast();
    fetchOperationsSnapshot();

    const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
    const socket = io(`${SOCKET_URL}/admin`);
    const refreshAll = () => {
      fetchStatsAndForecast();
      fetchOperationsSnapshot();
    };
    socket.on('kot:new', refreshAll);
    socket.on('kot:statusUpdate', fetchOperationsSnapshot);
    socket.on('table:statusChanged', fetchOperationsSnapshot);
    socket.on('order:billed', refreshAll);
    socket.on('settings:restaurantUpdated', fetchOperationsSnapshot);
    socket.on('report:new', fetchOperationsSnapshot);
    socket.on('report:resolved', fetchOperationsSnapshot);

    const handleCostUpdate = () => fetchStatsAndForecast();
    window.addEventListener('costStatusUpdated', handleCostUpdate);
    window.addEventListener('storeDataReset', refreshAll);

    return () => {
      window.removeEventListener('costStatusUpdated', handleCostUpdate);
      window.removeEventListener('storeDataReset', refreshAll);
      socket.disconnect();
    };
  }, [fetchStatsAndForecast, fetchOperationsSnapshot]);

  // Group active KOTs across every configured KDS station
  const allStationNames = Array.from(new Set([
    ...(kdsStations || []),
    ...activeKots.map(k => (k.station || 'Main Kitchen').trim()).filter(Boolean)
  ]));
  const kdsBifurcation = allStationNames.map((stationName) => {
    const stationKots = activeKots.filter(k => (k.station || 'Main Kitchen').trim() === stationName);
    return {
      stationName,
      count: stationKots.length,
      preparingCount: stationKots.filter(k => k.status === 'preparing').length,
      readyCount: stationKots.filter(k => k.status === 'ready').length,
      kots: stationKots
    };
  });

  const hasMissingCosts = costStatus?.reportsUnlocked === false || Number(costStatus?.pendingCount || 0) > 0;

  const safePeakHours = Array.isArray(peakHours) && peakHours.length > 0 ? peakHours : new Array(24).fill(0);

  const chartData = safePeakHours.map((vol, hour) => ({
    time: `${String(hour).padStart(2, '0')}:00`,
    Orders: typeof vol === 'number' && !isNaN(vol) ? parseFloat(vol.toFixed(1)) : 0
  }));

  return (
    <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] text-gray-200 space-y-6">
      {/* Header + Quick Order Dispatch Actions */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap justify-between items-start gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight">
              Dashboard
            </h1>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border flex items-center gap-1.5 ${
              storeInfo.storeClosed
                ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
            }`}>
              <Clock size={11} />
              {storeInfo.storeClosed ? 'Store Closed' : `Open · Resets ${storeInfo.storeClosingTime}`}
            </span>
          </div>
          <p className="text-gray-500 text-sm mt-1 font-medium uppercase tracking-widest">Live Operations &amp; Quick Dispatch</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => { setOrderModalMode('dine_in'); setIsPlaceOrderOpen(true); }}
            className="flex items-center gap-2 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-black px-4 py-2.5 rounded-xl font-black text-xs sm:text-sm uppercase tracking-wider shadow-[0_0_20px_rgba(245,158,11,0.25)] cursor-pointer transition-all"
          >
            <Utensils size={15} /> Place Dine-In / Takeaway Order
          </button>
          <button
            type="button"
            onClick={() => { setOrderModalMode('platform'); setIsPlaceOrderOpen(true); }}
            className="flex items-center gap-2 bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/35 px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm cursor-pointer transition-all"
          >
            <Globe size={15} /> Swiggy / Zomato Order
          </button>
        </div>
      </motion.div>

      {/* Non-blocking Missing Cost Price Accuracy Notice */}
      {hasMissingCosts && (
        <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-amber-100">
            <AlertTriangle size={15} className="text-amber-400 shrink-0" />
            <span>
              Analytics regarding cost price &amp; profit will not be fully accurate as{' '}
              <strong>{costStatus?.pendingCount || 0} item(s)</strong> have a missing cost price.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/admin/analytics?costs=1"
              className="px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/35 text-amber-300 font-bold text-[11px]"
            >
              Add Costs
            </Link>
            <Link
              to="/admin/menu?filter=missing_cost"
              className="px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 font-semibold text-[11px]"
            >
              Open Menu
            </Link>
          </div>
        </div>
      )}

      {/* Operations Command Row (Above Trend Chart) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Clickable Active KDS KOTs + Per-Station Bifurcation Trigger */}
        <button
          type="button"
          onClick={() => setShowKdsBifurcation(prev => !prev)}
          className={`text-left bg-[#0f0f0f] border rounded-2xl p-5 transition-all cursor-pointer ${
            showKdsBifurcation ? 'border-cyan-400/60 ring-1 ring-cyan-500/30 bg-cyan-500/[0.04]' : 'border-white/10 hover:border-cyan-500/40'
          }`}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-black uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
              <Monitor size={14} /> Active Kitchen KOTs
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/25">
              {showKdsBifurcation ? 'Hide Breakdown ▲' : 'Click for KDS Split ▼'}
            </span>
          </div>
          <p className="text-3xl font-black text-white font-mono">{activeKots.length}</p>
          <p className="text-xs text-gray-400 mt-1">
            Across <strong className="text-gray-200">{allStationNames.length} KDS station{allStationNames.length === 1 ? '' : 's'}</strong>
          </p>
        </button>

        {/* Tables & Pending Bills */}
        <Link
          to="/admin/tables"
          className="bg-[#0f0f0f] border border-white/10 hover:border-amber-500/40 rounded-2xl p-5 transition-all block"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-black uppercase tracking-widest text-amber-400 flex items-center gap-1.5">
              <Grid size={14} /> Occupied Tables
            </span>
            {tablesSummary.pendingBills > 0 && (
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/35">
                {tablesSummary.pendingBills} Ready to Bill
              </span>
            )}
          </div>
          <p className="text-3xl font-black text-white font-mono">
            {tablesSummary.occupied} <span className="text-lg text-gray-500 font-bold">/ {tablesSummary.total}</span>
          </p>
          <p className="text-xs text-gray-400 mt-1">Tap to manage floor &amp; generate bills →</p>
        </Link>

        {/* Cash Register & Closing Hours */}
        <Link
          to="/admin/shifts"
          className="bg-[#0f0f0f] border border-white/10 hover:border-emerald-500/40 rounded-2xl p-5 transition-all block"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-black uppercase tracking-widest text-emerald-400 flex items-center gap-1.5">
              <Wallet size={14} /> Register &amp; Store Hours
            </span>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
              shiftInfo ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-white/5 text-gray-400 border-white/10'
            }`}>
              {shiftInfo ? `Shift #${shiftInfo.id} Open` : 'Shift Closed'}
            </span>
          </div>
          <p className="text-3xl font-black text-white font-mono">
            ₹{Number(shiftInfo?.expectedCash || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-xs text-gray-400 mt-1">
            {storeInfo.storeClosed ? 'Store closed · ' : `Closes ${storeInfo.storeClosingTime} · `}Manage drawer &amp; cycle →
          </p>
        </Link>

        {/* Customer Alerts & Orders Link */}
        <Link
          to={activeReportsCount > 0 ? '/admin/reports' : '/admin/orders'}
          className="bg-[#0f0f0f] border border-white/10 hover:border-violet-500/40 rounded-2xl p-5 transition-all block"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-black uppercase tracking-widest text-violet-300 flex items-center gap-1.5">
              <BellRing size={14} /> Kitchen &amp; Table Pulse
            </span>
            {activeReportsCount > 0 && (
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/35">
                {activeReportsCount} Issues
              </span>
            )}
          </div>
          <p className="text-3xl font-black text-white font-mono">{activeReportsCount}</p>
          <p className="text-xs text-gray-400 mt-1">
            {activeReportsCount > 0 ? 'Unresolved customer feedback · View →' : 'All guest tables happy · View orders →'}
          </p>
        </Link>
      </div>

      {/* Expandable Multi-KDS Station Bifurcation Panel */}
      <AnimatePresence>
        {showKdsBifurcation && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="bg-[#0f0f0f] border border-cyan-500/30 rounded-2xl p-5 space-y-4 shadow-[0_0_30px_rgba(6,182,212,0.08)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h2 className="text-base font-serif font-black text-white flex items-center gap-2">
                  <Monitor size={17} className="text-cyan-400" />
                  Live KDS Station Bifurcation ({activeKots.length} Active KOTs)
                </h2>
                <p className="text-xs text-gray-400">Click any kitchen station below to inspect its live KOT tickets</p>
              </div>
              <Link
                to="/admin/kds"
                className="text-xs font-bold text-cyan-300 hover:text-cyan-200 px-3 py-1.5 rounded-xl bg-cyan-500/10 border border-cyan-500/25"
              >
                Manage KDS Displays →
              </Link>
            </div>

            {kdsBifurcation.length === 0 ? (
              <p className="text-sm text-gray-500 py-4 text-center">No KDS stations configured yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {kdsBifurcation.map((st) => {
                  const isOpen = expandedStation === st.stationName;
                  return (
                    <div
                      key={st.stationName}
                      className={`rounded-2xl border transition-all overflow-hidden ${
                        st.count > 0 ? 'bg-white/[0.03] border-white/15' : 'bg-white/[0.01] border-white/5 opacity-70'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedStation(isOpen ? null : st.stationName)}
                        className="w-full p-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-white/[0.02]"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-gray-100">{st.stationName}</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5 mt-1 text-[10px] font-bold">
                            <span className="text-gray-400">{st.preparingCount} Preparing</span>
                            <span className="text-gray-600">·</span>
                            <span className="text-emerald-400">{st.readyCount} Ready</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`px-2.5 py-1 rounded-xl text-sm font-black font-mono ${
                            st.count > 0 ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/35' : 'bg-white/5 text-gray-500'
                          }`}>
                            {st.count} KOT{st.count === 1 ? '' : 's'}
                          </span>
                          {st.count > 0 && (isOpen ? <ChevronDown size={15} className="text-gray-400" /> : <ChevronRight size={15} className="text-gray-400" />)}
                        </div>
                      </button>

                      {isOpen && st.kots.length > 0 && (
                        <div className="px-4 pb-3 pt-1 border-t border-white/10 space-y-2 max-h-56 overflow-y-auto">
                          {st.kots.map((k) => (
                            <div key={k.id} className="p-2.5 rounded-xl bg-black/50 border border-white/5 text-xs space-y-1">
                              <div className="flex items-center justify-between font-bold">
                                <span className="text-amber-400 font-mono">{k.kot_number} · {k.table_number || k.order_type}</span>
                                <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-gray-300">{k.status}</span>
                              </div>
                              <p className="text-gray-400 text-[11px] truncate">
                                {(k.items || []).map(it => `${it.quantity}× ${it.name}`).join(', ')}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Peak Hours Chart */}
      <motion.div
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}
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

      {/* Revenue & Orders KPI Boxes Shifted Below the Trend Chart */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <StatCard label="Total Revenue"    value={stats?.revenue ?? 0}       prefix="₹" icon={IndianRupee} delay={0.1} glowColor="rgba(251,191,36,0.04)" />
        <StatCard label="Total Orders"     value={stats?.totalOrders ?? 0}   prefix=""  icon={ShoppingBag} delay={0.2} glowColor="rgba(139,92,246,0.04)" />
        <StatCard label="Avg. Order Value" value={stats?.avgOrderValue ?? 0} prefix="₹" icon={TrendingUp}  delay={0.3} glowColor="rgba(34,197,94,0.04)" />
      </div>

      <PlaceOrderModal
        isOpen={isPlaceOrderOpen}
        defaultOrderType={orderModalMode}
        onClose={() => setIsPlaceOrderOpen(false)}
        onOrderPlaced={() => {
          fetchStatsAndForecast();
          fetchOperationsSnapshot();
        }}
      />
    </div>
  );
};

export default DashboardPage;
