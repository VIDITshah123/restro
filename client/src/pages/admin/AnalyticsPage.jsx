import { useState, useEffect, useCallback } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { motion } from 'framer-motion';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip,
  PieChart, Pie, Cell, CartesianGrid, AreaChart, Area
} from 'recharts';
import SafeChartContainer from '../../components/common/SafeChartContainer';
import PendingCostLockCard from '../../components/admin/PendingCostLockCard';
import {
  Download, TrendingUp, IndianRupee, ShoppingBag, Percent,
  Calendar, Award, Grid, Layers, AlertTriangle, ChevronDown, ChevronUp
} from 'lucide-react';

const COLORS = ['#f59e0b', '#8b5cf6', '#10b981', '#ef4444', '#3b82f6', '#ec4899'];

const darkTooltip = {
  contentStyle: { background: '#1a1a1a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', color: '#e5e7eb' },
  labelStyle: { color: '#f59e0b', fontWeight: 'bold', marginBottom: '4px' },
  cursor: { fill: 'rgba(255,255,255,0.03)' }
};

const toLocalYmd = (dateObj) => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const KpiCard = ({ label, value, subtitle, icon: Icon, color, delay }) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }}
    className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-5 sm:p-6 relative overflow-hidden"
  >
    <div className="flex items-center justify-between mb-3">
      <span className="text-[11px] text-gray-500 uppercase tracking-widest font-bold">{label}</span>
      <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: `${color}15`, border: `1px solid ${color}30` }}>
        <Icon size={16} style={{ color }} strokeWidth={1.5} />
      </div>
    </div>
    <h3 className="text-2xl sm:text-3xl font-black text-gray-100 tracking-tight">{value}</h3>
    {subtitle && <p className="text-[11px] text-gray-500 mt-1.5">{subtitle}</p>}
  </motion.div>
);

const SectionCard = ({ title, subtitle, icon: Icon, children, delay = 0 }) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }}
    className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-5 sm:p-6"
  >
    <div className="flex items-center justify-between gap-2 mb-5">
      <div>
        <h3 className="text-sm font-serif font-bold text-gray-200 uppercase tracking-widest flex items-center gap-2">
          {Icon && <Icon size={15} className="text-amber-400" />}
          {title}
        </h3>
        {subtitle && <p className="text-[11px] text-gray-500 mt-0.5">{subtitle}</p>}
      </div>
    </div>
    {children}
  </motion.div>
);

const AnalyticsPage = () => {
  const outletContext = useOutletContext() || {};
  const [searchParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [preset, setPreset] = useState('all'); // 'today' | '7d' | '30d' | 'all' | 'custom'
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [showPendingCosts, setShowPendingCosts] = useState(() => searchParams.get('costs') === '1');

  const applyPreset = (key) => {
    setPreset(key);
    const now = new Date();
    const today = toLocalYmd(now);
    if (key === 'today') {
      setDateRange({ start: today, end: today });
    } else if (key === '7d') {
      const s = new Date(now);
      s.setDate(s.getDate() - 6);
      setDateRange({ start: toLocalYmd(s), end: today });
    } else if (key === '30d') {
      const s = new Date(now);
      s.setDate(s.getDate() - 29);
      setDateRange({ start: toLocalYmd(s), end: today });
    } else if (key === 'all') {
      setDateRange({ start: '', end: '' });
    }
  };

  const fetchAnalytics = useCallback(async () => {
    try {
      setLoading(true);
      let url = '/analytics/comprehensive';
      const params = new URLSearchParams();
      if (dateRange.start) params.append('start', dateRange.start);
      if (dateRange.end) params.append('end', dateRange.end);
      if (params.toString()) url += `?${params.toString()}`;
      const res = await api.get(url);
      setData(res.data.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [dateRange]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  useEffect(() => {
    const handleCostUpdate = () => {
      fetchAnalytics();
    };
    window.addEventListener('costStatusUpdated', handleCostUpdate);
    return () => window.removeEventListener('costStatusUpdated', handleCostUpdate);
  }, [fetchAnalytics]);

  const exportCSV = (filename, rows) => {
    if (!rows || !rows.length) return;
    const keys = Object.keys(rows[0]);
    const csvContent = [keys.join(','), ...rows.map(row => keys.map(k => `"${row[k] ?? ''}"`).join(','))].join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv' }));
    link.download = filename;
    link.click();
  };

  const downloadSummaryReport = () => {
    if (!data) return;
    exportCSV('summary_report.csv', [
      { Metric: 'Range Start', Value: dateRange.start || 'All Time' },
      { Metric: 'Range End', Value: dateRange.end || 'Present' },
      { Metric: 'Total Orders', Value: data.summary.totalOrders },
      { Metric: 'Total Revenue', Value: data.summary.revenue },
      { Metric: 'Average Order Value', Value: data.summary.avgOrderValue },
      { Metric: 'Today Orders', Value: data.todaySummary.totalOrders },
      { Metric: 'Today Revenue', Value: data.todaySummary.revenue },
      { Metric: 'Gross Sales', Value: data.profitData.grossSales },
      { Metric: 'Net Profit', Value: data.profitData.netProfit },
    ]);
  };

  const downloadDetailedReport = () => {
    if (!data) return;
    exportCSV('category_performance.csv', data.categoryPerformance);
    exportCSV('dish_performance.csv', data.topDishes.concat(data.leastDishes));
    exportCSV('channel_breakdown.csv', data.channelBreakdown || []);
    exportCSV('daily_trend.csv', data.dailyTrend || []);
    exportCSV('waiter_performance.csv', data.waiterLeaderboard || []);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center text-gray-600">
        <p className="text-sm uppercase tracking-widest animate-pulse">Loading analytics…</p>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center text-red-400">
        <p className="text-sm">Failed to load analytics</p>
      </div>
    );
  }

  const costPriceStatus = data.costPriceStatus || { reportsUnlocked: true, pendingCount: 0 };
  const hasMissingCosts = costPriceStatus.reportsUnlocked === false || Number(costPriceStatus.pendingCount || 0) > 0;

  const dailyTrend = data.dailyTrend || [];
  const channelBreakdown = data.channelBreakdown || [];
  const waiterLeaderboard = data.waiterLeaderboard || [];
  const tableLeaderboard = data.tableLeaderboard || [];
  const totalChannelRevenue = channelBreakdown.reduce((s, c) => s + (c.revenue || 0), 0);
  const profitSubtext = (hasMissingCosts || data.profitData?.partialCostData)
    ? `From items with cost price (${Number(data.profitData?.grossSales || 0) > 0 ? `₹${Number(data.profitData.grossSales).toLocaleString('en-IN')} sales` : 'awaiting costed orders'})`
    : undefined;

  return (
    <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] text-gray-200 space-y-6">
      {/* Header & Exports */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col lg:flex-row lg:justify-between lg:items-start gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight">
            Analytics
          </h1>
          <p className="text-gray-500 text-xs sm:text-sm mt-1 uppercase tracking-widest">
            Reports & Performance Hub
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={downloadSummaryReport}
            className="flex items-center gap-2 bg-white/5 border border-white/10 text-gray-300 hover:text-white hover:bg-white/10 px-4 py-2.5 rounded-xl font-medium text-xs sm:text-sm transition-all cursor-pointer"
          >
            <Download size={15} /> Summary CSV
          </button>
          <button
            onClick={downloadDetailedReport}
            className="flex items-center gap-2 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-bold px-4 py-2.5 rounded-xl text-xs sm:text-sm shadow-[0_0_15px_rgba(245,158,11,0.2)] hover:shadow-[0_0_20px_rgba(245,158,11,0.35)] transition-all uppercase tracking-wider cursor-pointer"
          >
            <Download size={15} /> Detailed Reports
          </button>
        </div>
      </motion.div>

      {/* Missing Cost Price Accuracy Notice (Non-blocking) */}
      {hasMissingCosts && (
        <div className="space-y-3">
          <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-amber-100">
              <AlertTriangle size={15} className="text-amber-400 shrink-0" />
              <span>
                Analytics regarding cost price &amp; profit will not be fully accurate as{' '}
                <strong>{costPriceStatus.pendingCount || 0} item(s)</strong> have a missing cost price.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowPendingCosts(v => !v)}
                className="flex items-center gap-1 px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/35 text-amber-300 font-bold text-[11px] cursor-pointer"
              >
                <span>Add Missing Costs ({costPriceStatus.pendingCount || 0})</span>
                {showPendingCosts ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
              <Link
                to="/admin/menu?filter=missing_cost"
                className="px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 font-semibold text-[11px]"
              >
                Open Menu
              </Link>
            </div>
          </div>

          {showPendingCosts && (
            <PendingCostLockCard
              costPriceStatus={costPriceStatus}
              title="Missing Menu Cost Prices"
              description="Add cost prices below to improve net profit and margin accuracy. All other analytics remain available."
              onUnlocked={(nextStatus) => {
                if (nextStatus?.reportsUnlocked) setShowPendingCosts(false);
                outletContext.refreshRestaurantSettings?.();
                fetchAnalytics();
              }}
            />
          )}
        </div>
      )}

      {/* Date Range Filter Bar */}
      <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400 mr-1">
            <Calendar size={14} className="text-amber-400" /> Quick Range:
          </span>
          {[
            { key: 'today', label: 'Today' },
            { key: '7d', label: 'Last 7 Days' },
            { key: '30d', label: 'Last 30 Days' },
            { key: 'all', label: 'All Time' },
          ].map(p => (
            <button
              key={p.key}
              onClick={() => applyPreset(p.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                preset === p.key
                  ? 'bg-amber-500 text-black border-amber-500'
                  : 'bg-[#161616] border-white/10 text-gray-400 hover:text-gray-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 bg-[#161616] border border-white/10 rounded-xl px-3 py-1.5">
            <span className="text-[11px] text-gray-500 uppercase font-bold">From</span>
            <input
              type="date"
              value={dateRange.start}
              onChange={e => {
                setPreset('custom');
                setDateRange(prev => ({ ...prev, start: e.target.value }));
              }}
              className="text-xs bg-transparent text-gray-200 outline-none font-bold"
            />
          </div>
          <div className="flex items-center gap-2 bg-[#161616] border border-white/10 rounded-xl px-3 py-1.5">
            <span className="text-[11px] text-gray-500 uppercase font-bold">To</span>
            <input
              type="date"
              value={dateRange.end}
              onChange={e => {
                setPreset('custom');
                setDateRange(prev => ({ ...prev, end: e.target.value }));
              }}
              className="text-xs bg-transparent text-gray-200 outline-none font-bold"
            />
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Total Revenue"   value={`₹${Number(data.summary.revenue || 0).toLocaleString('en-IN')}`} icon={IndianRupee} color="#f59e0b" delay={0} />
        <KpiCard label="Total Orders"    value={data.summary.totalOrders || 0} icon={ShoppingBag} color="#8b5cf6" delay={0.05} />
        <KpiCard label="Net Profit"      value={`₹${Number(data.profitData.netProfit || 0).toLocaleString('en-IN')}`} subtitle={profitSubtext} icon={TrendingUp} color="#10b981" delay={0.1} />
        <KpiCard label="Avg Order Value" value={`₹${data.summary.avgOrderValue || 0}`} icon={Percent} color="#3b82f6" delay={0.15} />
      </div>

      {/* NEW 1: Daily Revenue & Order Trend Chart */}
      <SectionCard
        title="Daily Revenue & Order Volume Trend"
        subtitle={dateRange.start || dateRange.end ? `Filtered: ${dateRange.start || 'Start'} to ${dateRange.end || 'Today'}` : 'Showing last 30 days of order activity'}
        icon={TrendingUp}
        delay={0.2}
      >
        {dailyTrend.length === 0 ? (
          <div className="h-56 flex items-center justify-center border border-dashed border-white/10 rounded-xl text-xs text-gray-500">
            No orders recorded for the selected date range.
          </div>
        ) : (
          <SafeChartContainer height={256}>
            <AreaChart data={dailyTrend} margin={{ top: 10, right: 15, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="dailyRevGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.04)" />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6b7280' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#6b7280' }} axisLine={false} tickLine={false} />
              <Tooltip
                {...darkTooltip}
                formatter={(value, name) => (name === 'revenue' ? [`₹${Number(value).toLocaleString('en-IN')}`, 'Revenue'] : [value, 'Orders'])}
              />
              <Area type="monotone" dataKey="revenue" stroke="#f59e0b" strokeWidth={2.5} fill="url(#dailyRevGrad)" />
            </AreaChart>
          </SafeChartContainer>
        )}
      </SectionCard>

      {/* NEW 2: Order Channel & Platform Breakdown + Payment Method */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard title="Order Channel & Platform Mix" subtitle="Dine-In vs Takeaway vs Delivery & Online Platforms" icon={Layers} delay={0.25}>
          {channelBreakdown.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-gray-600">
              No channel activity in selected range.
            </div>
          ) : (
            <div className="space-y-4">
              <SafeChartContainer height={208}>
                <PieChart>
                  <Pie data={channelBreakdown} dataKey="revenue" nameKey="channel" cx="50%" cy="50%" innerRadius={55} outerRadius={80} paddingAngle={4}>
                    {channelBreakdown.map((_, idx) => (
                      <Cell key={`ch-${idx}`} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip {...darkTooltip} formatter={(value) => `₹${Number(value).toLocaleString('en-IN')}`} />
                </PieChart>
              </SafeChartContainer>
              <div className="space-y-2 border-t border-white/5 pt-3 text-xs">
                {channelBreakdown.map((ch, idx) => {
                  const pct = totalChannelRevenue > 0 ? Math.round((ch.revenue / totalChannelRevenue) * 100) : 0;
                  return (
                    <div key={ch.channel} className="flex items-center justify-between gap-3 bg-white/[0.02] rounded-xl px-3 py-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COLORS[idx % COLORS.length] }} />
                        <span className="font-bold text-gray-200 truncate">{ch.channel}</span>
                        <span className="text-[10px] text-gray-500">({ch.orders} orders · {pct}%)</span>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <span className="font-bold text-amber-400 block">₹{Number(ch.revenue).toLocaleString('en-IN')}</span>
                        <span className="text-[10px] text-gray-500">Avg ₹{ch.avgOrderValue}</span>
                        {Number(ch.commission) > 0 && (
                          <span className="text-[10px] text-emerald-400 block">
                            Net ₹{Number(ch.netPayout).toLocaleString('en-IN')} (-₹{Number(ch.commission).toLocaleString('en-IN')} comm)
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Revenue by Payment Method" subtitle="Settled & billed transactions" delay={0.3}>
          {data.paymentBreakdown.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-gray-600">
              No billed transactions in selected range.
            </div>
          ) : (
            <SafeChartContainer height={256}>
              <PieChart>
                <Pie
                  data={data.paymentBreakdown}
                  dataKey="revenue"
                  nameKey="payment_method"
                  cx="50%"
                  cy="50%"
                  outerRadius={90}
                  innerRadius={45}
                  paddingAngle={3}
                  label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                  labelLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                >
                  {data.paymentBreakdown.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip {...darkTooltip} formatter={(value) => `₹${Number(value).toLocaleString('en-IN')}`} />
              </PieChart>
            </SafeChartContainer>
          )}
        </SectionCard>
      </div>

      {/* NEW 3: Waiter Performance & Top Tables Leaderboards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard title="Waiter Sales Leaderboard" subtitle="Ranked by total order value handled" icon={Award} delay={0.35}>
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[340px]">
              <thead>
                <tr className="border-b border-white/5 text-[11px] text-gray-500 uppercase tracking-wider">
                  <th className="pb-3">Waiter</th>
                  <th className="pb-3 text-right">Orders</th>
                  <th className="pb-3 text-right">Avg Bill</th>
                  <th className="pb-3 text-right">Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-xs">
                {waiterLeaderboard.length === 0 ? (
                  <tr>
                    <td colSpan="4" className="py-8 text-center text-gray-600">No waiter-attributed orders in this range.</td>
                  </tr>
                ) : (
                  waiterLeaderboard.map((w, idx) => (
                    <tr key={w.waiter_id} className="hover:bg-white/[0.02]">
                      <td className="py-3 font-bold text-gray-200 flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-amber-500/15 text-amber-400 text-[10px] font-black inline-flex items-center justify-center">
                          {idx + 1}
                        </span>
                        {w.waiter_name}
                      </td>
                      <td className="py-3 text-right font-mono text-gray-400">{w.orders_handled}</td>
                      <td className="py-3 text-right font-mono text-gray-400">₹{w.avg_order_value}</td>
                      <td className="py-3 text-right font-mono font-black text-emerald-400">₹{Number(w.total_sales).toLocaleString('en-IN')}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <SectionCard title="Top Performing Tables" subtitle="Highest-grossing dine-in tables" icon={Grid} delay={0.4}>
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[340px]">
              <thead>
                <tr className="border-b border-white/5 text-[11px] text-gray-500 uppercase tracking-wider">
                  <th className="pb-3">Table</th>
                  <th className="pb-3 text-right">Orders</th>
                  <th className="pb-3 text-right">Avg Bill</th>
                  <th className="pb-3 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-xs">
                {tableLeaderboard.length === 0 ? (
                  <tr>
                    <td colSpan="4" className="py-8 text-center text-gray-600">No dine-in table orders in this range.</td>
                  </tr>
                ) : (
                  tableLeaderboard.map((t, idx) => (
                    <tr key={t.table_id} className="hover:bg-white/[0.02]">
                      <td className="py-3 font-bold text-gray-200 flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-purple-500/15 text-purple-400 text-[10px] font-black inline-flex items-center justify-center">
                          {idx + 1}
                        </span>
                        {t.table_number}
                      </td>
                      <td className="py-3 text-right font-mono text-gray-400">{t.orders_count}</td>
                      <td className="py-3 text-right font-mono text-gray-400">₹{t.avg_bill}</td>
                      <td className="py-3 text-right font-mono font-black text-amber-400">₹{Number(t.total_revenue).toLocaleString('en-IN')}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>

      {/* Existing Charts: Top Dishes, Category Revenue, Least Dishes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <SectionCard title="Top 5 Dishes by Volume" delay={0.45}>
          <SafeChartContainer height={256}>
            <BarChart data={data.topDishes}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.04)" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#4b5563' }} axisLine={false} tickLine={false} interval={0} tickFormatter={(v) => v.length > 12 ? v.substring(0, 12) + '...' : v} />
              <YAxis tick={{ fontSize: 11, fill: '#4b5563' }} axisLine={false} tickLine={false} />
              <Tooltip {...darkTooltip} />
              <Bar dataKey="total_sold" fill="#f59e0b" radius={[6, 6, 0, 0]} />
            </BarChart>
          </SafeChartContainer>
        </SectionCard>

        <SectionCard title="Category Revenue (₹)" delay={0.5}>
          <SafeChartContainer height={256}>
            <PieChart>
              <Pie
                data={data.categoryPerformance}
                dataKey="revenue"
                nameKey="category"
                cx="50%"
                cy="50%"
                innerRadius={55}
                outerRadius={80}
                paddingAngle={4}
              >
                {data.categoryPerformance.map((_, index) => (
                  <Cell key={`cat-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip {...darkTooltip} formatter={(value) => `₹${Number(value).toLocaleString('en-IN')}`} />
            </PieChart>
          </SafeChartContainer>
        </SectionCard>

        <SectionCard title="Least Performing Dishes" delay={0.55}>
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[260px]">
              <thead>
                <tr className="border-b border-white/5">
                  <th className="pb-3 text-xs text-gray-600 uppercase tracking-wider">Dish</th>
                  <th className="pb-3 text-xs text-gray-600 uppercase tracking-wider text-right">Sold</th>
                  <th className="pb-3 text-xs text-gray-600 uppercase tracking-wider text-right">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {data.leastDishes.length === 0 ? (
                  <tr>
                    <td colSpan="3" className="py-8 text-center text-xs text-gray-600">No dish sales yet.</td>
                  </tr>
                ) : (
                  data.leastDishes.map((dish, i) => (
                    <tr key={i} className="border-b border-white/5 last:border-0 text-xs">
                      <td className="py-3 font-medium text-gray-300">{dish.name}</td>
                      <td className="py-3 text-gray-500 text-right">{dish.total_sold}</td>
                      <td className="py-3 font-black text-red-400 text-right">₹{dish.revenue}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>
    </div>
  );
};

export default AnalyticsPage;
