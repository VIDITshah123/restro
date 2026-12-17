const db = require('../db');
const { getCostPriceStatus } = require('../utils/restaurantConfig');

const buildLocalDateFilter = (start, end, alias = '') => {
  const col = alias ? `${alias}.placed_at` : 'placed_at';
  const clauses = [];
  const params = [];

  if (start) {
    clauses.push(`date(${col}, 'localtime') >= ?`);
    params.push(start);
  }
  if (end) {
    clauses.push(`date(${col}, 'localtime') <= ?`);
    params.push(end);
  }

  return {
    sql: clauses.length ? `AND ${clauses.join(' AND ')}` : '',
    params,
  };
};

const getComprehensiveAnalytics = (req, res) => {
  const start = (req.query.start || '').trim();
  const end = (req.query.end || '').trim();

  const { sql: timeFilter, params } = buildLocalDateFilter(start, end);
  const { sql: oTimeFilter, params: oParams } = buildLocalDateFilter(start, end, 'o');

  const todayRow = db.prepare("SELECT date('now', 'localtime') as d").get();
  const todayLocal = todayRow?.d || new Date().toISOString().split('T')[0];
  const { sql: todayFilter, params: todayParams } = buildLocalDateFilter(
    start || todayLocal,
    end || (start ? '' : todayLocal)
  );
  const { sql: oTodayFilter, params: oTodayParams } = buildLocalDateFilter(
    start || todayLocal,
    end || (start ? '' : todayLocal),
    'o'
  );

  try {
    const costPriceStatus = getCostPriceStatus(db, { includeItems: true });

    // 1. High-Level Summary (Filtered Range / All Time)
    const summary = db.prepare(`
      SELECT
        COUNT(*) as totalOrders,
        COALESCE(SUM(total_amount), 0) as revenue
      FROM orders
      WHERE is_hidden = 0 AND COALESCE(status, '') != 'cancelled' ${timeFilter}
    `).get(...params);
    summary.avgOrderValue = summary.totalOrders > 0
      ? parseFloat((summary.revenue / summary.totalOrders).toFixed(2))
      : 0;

    const todaySummary = db.prepare(`
      SELECT
        COUNT(*) as totalOrders,
        COALESCE(SUM(total_amount), 0) as revenue
      FROM orders
      WHERE is_hidden = 0 AND COALESCE(status, '') != 'cancelled' ${todayFilter}
    `).get(...todayParams);

    if (!costPriceStatus.reportsUnlocked) {
      return res.json({
        success: true,
        data: {
          costPriceStatus,
          summary: { totalOrders: summary.totalOrders, revenue: null, avgOrderValue: null },
          todaySummary: { totalOrders: todaySummary.totalOrders, revenue: null },
          paymentBreakdown: [],
          profitData: { grossSales: null, totalCost: null, netProfit: null, locked: true },
          todayProfitData: { grossSales: null, totalCost: null, netProfit: null, locked: true },
          topDishes: [],
          leastDishes: [],
          categoryPerformance: [],
          dailyTrend: [],
          revenue7Days: [],
          channelBreakdown: [],
          waiterLeaderboard: [],
          tableLeaderboard: [],
        }
      });
    }

    // 2. Payment Method Breakdown (respects date filter)
    const paymentBreakdown = db.prepare(`
      SELECT COALESCE(NULLIF(TRIM(payment_method), ''), 'Unspecified') as payment_method,
             COALESCE(SUM(total_amount), 0) as revenue,
             COUNT(*) as orders
      FROM orders
      WHERE is_hidden = 0 AND status = 'billed' ${timeFilter}
      GROUP BY COALESCE(NULLIF(TRIM(payment_method), ''), 'Unspecified')
      ORDER BY revenue DESC
    `).all(...params);

    // 3. Profit & Margin Tracking (falls back to current menu_items.cost_price if historical order item had 0)
    const profitData = db.prepare(`
      SELECT
        COALESCE(SUM(oi.price * oi.quantity), 0) as grossSales,
        COALESCE(SUM(COALESCE(NULLIF(oi.cost_price, 0), m.cost_price, 0) * oi.quantity), 0) as totalCost
      FROM order_items oi
      JOIN menu_items m ON oi.menu_item_id = m.id
      JOIN orders o ON oi.order_id = o.id
      WHERE o.is_hidden = 0 AND o.status = 'billed'
        AND (oi.is_cancelled = 0 OR oi.is_cancelled IS NULL)
        ${oTimeFilter}
    `).get(...oParams);
    profitData.netProfit = parseFloat((profitData.grossSales - profitData.totalCost).toFixed(2));

    const todayProfitData = db.prepare(`
      SELECT
        COALESCE(SUM(oi.price * oi.quantity), 0) as grossSales,
        COALESCE(SUM(COALESCE(NULLIF(oi.cost_price, 0), m.cost_price, 0) * oi.quantity), 0) as totalCost
      FROM order_items oi
      JOIN menu_items m ON oi.menu_item_id = m.id
      JOIN orders o ON oi.order_id = o.id
      WHERE o.is_hidden = 0 AND o.status = 'billed'
        AND (oi.is_cancelled = 0 OR oi.is_cancelled IS NULL)
        ${oTodayFilter}
    `).get(...oTodayParams);
    todayProfitData.netProfit = parseFloat((todayProfitData.grossSales - todayProfitData.totalCost).toFixed(2));

    // 4. Dish Performance (Best & Least)
    const dishPerformance = db.prepare(`
      SELECT m.name, SUM(oi.quantity) as total_sold, COALESCE(SUM(oi.price * oi.quantity), 0) as revenue
      FROM order_items oi
      JOIN menu_items m ON oi.menu_item_id = m.id
      JOIN orders o ON oi.order_id = o.id
      WHERE o.is_hidden = 0 AND COALESCE(o.status, '') != 'cancelled'
        AND (oi.is_cancelled = 0 OR oi.is_cancelled IS NULL)
        ${oTimeFilter}
      GROUP BY m.id
      ORDER BY total_sold DESC
    `).all(...oParams);

    const topDishes = dishPerformance.slice(0, 5);
    const leastDishes = dishPerformance.length > 5
      ? dishPerformance.slice(-5).reverse()
      : [...dishPerformance].reverse();

    // 5. Category-wise performance
    const categoryPerformance = db.prepare(`
      SELECT m.category, SUM(oi.quantity) as total_sold, COALESCE(SUM(oi.price * oi.quantity), 0) as revenue
      FROM order_items oi
      JOIN menu_items m ON oi.menu_item_id = m.id
      JOIN orders o ON oi.order_id = o.id
      WHERE o.is_hidden = 0 AND COALESCE(o.status, '') != 'cancelled'
        AND (oi.is_cancelled = 0 OR oi.is_cancelled IS NULL)
        ${oTimeFilter}
      GROUP BY m.category
      ORDER BY revenue DESC
    `).all(...oParams);

    // 6. Daily Revenue & Order Trend (Filtered Range or Last 30 Days)
    const dailyTrend = db.prepare(`
      SELECT
        date(placed_at, 'localtime') as date,
        COUNT(*) as orders,
        ROUND(COALESCE(SUM(total_amount), 0), 2) as revenue
      FROM orders
      WHERE is_hidden = 0 AND COALESCE(status, '') != 'cancelled'
        ${timeFilter || "AND placed_at >= datetime('now', '-30 days')"}
      GROUP BY date(placed_at, 'localtime')
      ORDER BY date ASC
    `).all(...params);

    // 7. Order Channel & Platform Breakdown (Dine-In, Takeaway, Delivery, Online)
    const channelBreakdown = db.prepare(`
      SELECT
        CASE
          WHEN is_online = 1 AND COALESCE(TRIM(online_platform), '') != '' THEN 'Online (' || TRIM(online_platform) || ')'
          WHEN is_online = 1 THEN 'Online Order'
          WHEN order_type = 'takeaway' THEN 'Takeaway'
          WHEN order_type = 'delivery' THEN 'Free Home Delivery'
          ELSE 'Dine-In'
        END as channel,
        COUNT(*) as orders,
        ROUND(COALESCE(SUM(total_amount), 0), 2) as revenue,
        ROUND(CASE WHEN COUNT(*) > 0 THEN COALESCE(SUM(total_amount), 0) / COUNT(*) ELSE 0 END, 2) as avgOrderValue
      FROM orders
      WHERE is_hidden = 0 AND COALESCE(status, '') != 'cancelled' ${timeFilter}
      GROUP BY channel
      ORDER BY revenue DESC
    `).all(...params);

    // 8. Waiter Sales Performance Leaderboard
    const waiterLeaderboard = db.prepare(`
      SELECT
        w.id as waiter_id,
        w.name as waiter_name,
        COUNT(DISTINCT o.id) as orders_handled,
        ROUND(COALESCE(SUM(o.total_amount), 0), 2) as total_sales,
        ROUND(CASE WHEN COUNT(DISTINCT o.id) > 0 THEN COALESCE(SUM(o.total_amount), 0) / COUNT(DISTINCT o.id) ELSE 0 END, 2) as avg_order_value
      FROM orders o
      JOIN waiters w ON o.waiter_id = w.id
      WHERE o.is_hidden = 0 AND COALESCE(o.status, '') != 'cancelled' ${oTimeFilter}
      GROUP BY w.id, w.name
      ORDER BY total_sales DESC
    `).all(...oParams);

    // 9. Top Performing Tables Leaderboard (Dine-In)
    const tableLeaderboard = db.prepare(`
      SELECT
        t.id as table_id,
        CASE WHEN t.is_deleted = 1 THEN t.table_number || ' (Deleted)' ELSE t.table_number END as table_number,
        COUNT(DISTINCT o.id) as orders_count,
        ROUND(COALESCE(SUM(o.total_amount), 0), 2) as total_revenue,
        ROUND(CASE WHEN COUNT(DISTINCT o.id) > 0 THEN COALESCE(SUM(o.total_amount), 0) / COUNT(DISTINCT o.id) ELSE 0 END, 2) as avg_bill
      FROM orders o
      JOIN tables t ON o.table_id = t.id
      WHERE o.is_hidden = 0
        AND COALESCE(o.status, '') != 'cancelled'
        AND COALESCE(o.order_type, 'dine_in') = 'dine_in'
        ${oTimeFilter}
      GROUP BY t.id, t.table_number, t.is_deleted
      ORDER BY total_revenue DESC
      LIMIT 10
    `).all(...oParams);

    res.json({
      success: true,
      data: {
        costPriceStatus,
        summary,
        todaySummary,
        paymentBreakdown,
        profitData,
        todayProfitData,
        topDishes,
        leastDishes,
        categoryPerformance,
        dailyTrend,
        revenue7Days: dailyTrend, // backwards compatibility
        channelBreakdown,
        waiterLeaderboard,
        tableLeaderboard,
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Failed to fetch analytics' });
  }
};

const getTopDishes = (req, res) => {
  try {
    const costPriceStatus = getCostPriceStatus(db);
    if (!costPriceStatus.reportsUnlocked) {
      return res.json({ success: true, data: [], costPriceStatus });
    }
    const limit = req.query.limit ? parseInt(req.query.limit, 10) : 10;
    const start = (req.query.start || '').trim();
    const end = (req.query.end || '').trim();
    const { sql: oTimeFilter, params: oParams } = buildLocalDateFilter(start, end, 'o');

    const query = `
      SELECT m.name, SUM(oi.quantity) as total_sold, COALESCE(SUM(oi.price * oi.quantity), 0) as revenue
      FROM order_items oi
      JOIN menu_items m ON oi.menu_item_id = m.id
      JOIN orders o ON oi.order_id = o.id
      WHERE o.is_hidden = 0 AND COALESCE(o.status, '') != 'cancelled'
        AND (oi.is_cancelled = 0 OR oi.is_cancelled IS NULL)
        ${oTimeFilter}
      GROUP BY m.id
      ORDER BY total_sold DESC
      LIMIT ?
    `;

    const dishPerformance = db.prepare(query).all(...oParams, limit);
    res.json({ success: true, data: dishPerformance, costPriceStatus });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Failed to fetch top dishes' });
  }
};

module.exports = {
  getComprehensiveAnalytics,
  getTopDishes
};
