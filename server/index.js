const path = require('path');
const envFile = (process.env.ENV_FILE || '').trim();
require('dotenv').config(
  envFile ? { path: path.isAbsolute(envFile) ? envFile : path.resolve(__dirname, envFile) } : undefined
);
const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const db = require('./db');

let activeHelpRequests = [];

const errorHandler = require('./middleware/errorHandler');
const { authenticate, authorize, requireFeature } = require('./middleware/authMiddleware');
const { getLicenseConfig } = require('./utils/restaurantConfig');

const authController = require('./controllers/authController');
const menuController = require('./controllers/menuController');
const tableController = require('./controllers/tableController');
const orderController = require('./controllers/orderController');
const kotController = require('./controllers/kotController');
const analyticsController = require('./controllers/analyticsController');
const waiterController = require('./controllers/waiterController');
const variantController = require('./controllers/variantController');
const reportController = require('./controllers/reportController');
const staffController = require('./controllers/staffController');
const settingsController = require('./controllers/settingsController');
const shiftController = require('./controllers/shiftController');
const kdsController = require('./controllers/kdsController');
const superAdminController = require('./controllers/superAdminController');
const { corsOriginValidator, enforceHttpsMiddleware } = require('./config/security');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

// Enforce HTTPS & security headers in production + explicit CORS origin allowlist
app.use(enforceHttpsMiddleware);
app.use(cors({ origin: corsOriginValidator, credentials: true }));
app.use(express.json());

// Set up Socket.IO with CORS allowlist
const io = new Server(server, {
  cors: {
    origin: corsOriginValidator,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    credentials: true
  }
});

// Pass IO instance to req
app.use((req, res, next) => {
  req.io = io;
  next();
});

// Socket namespaces
io.of('/customer').on('connection', (socket) => {
  socket.on('join:order', ({ orderId }) => {
    socket.join(`order:${orderId}`);
  });
  socket.on('join:table', ({ tableId }) => {
    socket.join(`table:${tableId}`);
  });
  socket.on('help:request', ({ tableId }) => {
    try {
      const parsedTableId = parseInt(tableId);
      if (!activeHelpRequests.some(r => r.id === parsedTableId)) {
        const table = db.prepare('SELECT table_number FROM tables WHERE id = ?').get(parsedTableId);
        const tableNumber = table ? table.table_number : `Table ${tableId}`;
        activeHelpRequests.push({
          id: parsedTableId,
          tableId: parsedTableId,
          tableNumber,
          timestamp: new Date().toISOString()
        });
        io.of('/admin').to('admin:global').emit('help:list', activeHelpRequests);
      }
    } catch (e) {
      console.error('Socket help:request error:', e);
    }
  });
});
io.of('/kitchen').on('connection', (socket) => {
  socket.join('kitchen:global');
});
io.of('/admin').on('connection', (socket) => {
  socket.join('admin:global');
  socket.emit('help:list', activeHelpRequests);
  
  socket.on('help:resolve', ({ tableId }) => {
    try {
      const parsedTableId = parseInt(tableId);
      activeHelpRequests = activeHelpRequests.filter(r => r.id !== parsedTableId);
      io.of('/admin').to('admin:global').emit('help:list', activeHelpRequests);
    } catch (e) {
      console.error('Socket help:resolve error:', e);
    }
  });
});
io.of('/waiter').on('connection', (socket) => {
  socket.join('waiter:global');
});

// --- REST API Routes --- //

// Health Check (used by EC2 Nginx / PM2 / UptimeRobot)
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    restaurant: process.env.RESTAURANT_NAME || 'Yummy Bites',
    uptime: Math.floor(process.uptime()),
    database: 'connected',
    turso: typeof db.getTursoStatus === 'function' ? db.getTursoStatus() : { enabled: false },
    timestamp: new Date().toISOString()
  });
});

// Auth
app.post('/api/auth/login', authController.login);
app.post('/api/auth/super-admin/login', authController.superAdminLogin);
app.post('/api/auth/google', authController.googleLogin);
app.post('/api/auth/waiter-login', waiterController.waiterLogin);
app.post('/api/auth/waiter-google', waiterController.googleWaiterLogin);
app.post('/api/auth/pin-switch', authController.pinSwitch);
app.post('/api/auth/pin', authenticate, authorize(['admin', 'manager']), authController.updateMyPin);
app.post('/api/auth/logout', authenticate, authController.logout);

// Super Admin Control Center
app.get('/api/super-admin/overview', authenticate, authorize('superadmin'), superAdminController.getSuperAdminOverview);
app.put('/api/super-admin/license', authenticate, authorize('superadmin'), superAdminController.updateLicenseConfig);
app.put('/api/super-admin/store-settings', authenticate, authorize('superadmin'), superAdminController.updateStoreSettingsBySuperAdmin);
app.post('/api/super-admin/store-accounts', authenticate, authorize('superadmin'), superAdminController.createStoreAccount);
app.put('/api/super-admin/store-accounts/:id', authenticate, authorize('superadmin'), superAdminController.updateStoreAccount);
app.delete('/api/super-admin/store-accounts/:id', authenticate, authorize('superadmin'), superAdminController.deleteStoreAccount);

// Menu
app.get('/api/menu', variantController.getMenuWithVariants);
app.get('/api/menu/pending-costs', authenticate, authorize(['admin', 'manager']), menuController.getPendingCostItems);
app.patch('/api/menu/cost-prices', authenticate, authorize('admin'), menuController.bulkUpdateCostPrices);
app.get('/api/menu/categories', menuController.getCategories);
app.get('/api/menu/stations', menuController.getCategoryStations);
app.post('/api/menu/stations', authenticate, authorize('admin'), menuController.updateCategoryStations);
app.post('/api/menu/categories/order', authenticate, authorize('admin'), menuController.updateCategoryOrder);
app.post('/api/menu/bulk', authenticate, authorize('admin'), menuController.bulkImportMenu);
app.post('/api/menu', authenticate, authorize('admin'), menuController.createMenuItem);
app.put('/api/menu/:id', authenticate, authorize('admin'), menuController.updateMenuItem);
app.delete('/api/menu/:id', authenticate, authorize('admin'), menuController.deleteMenuItem);
app.patch('/api/menu/:id/availability', authenticate, authorize('admin'), menuController.toggleAvailability);

// Menu Variants
app.get('/api/menu/:id/variants', variantController.getVariants);
app.post('/api/menu/:id/variants', authenticate, authorize('admin'), variantController.createVariant);
app.put('/api/menu/:id/variants/:variantId', authenticate, authorize('admin'), variantController.updateVariant);
app.delete('/api/menu/:id/variants/:variantId', authenticate, authorize('admin'), variantController.deleteVariant);

// Table Groups
app.get('/api/table-groups', tableController.getTableGroups);
app.post('/api/table-groups', authenticate, authorize('admin'), tableController.createTableGroup);
app.delete('/api/table-groups/:id', authenticate, authorize('admin'), tableController.deleteTableGroup);

// Tables — ORDER MATTERS: specific paths before :param paths
app.post('/api/tables/merge', authenticate, tableController.mergeTables);
app.post('/api/tables/transfer', authenticate, tableController.transferTableSession);
app.get('/api/tables', tableController.getTables);
app.post('/api/tables', authenticate, authorize('admin'), tableController.createTable);
app.get('/api/tables/:tableId', tableController.getTableById);
app.put('/api/tables/:id', authenticate, authorize('admin'), tableController.updateTable);
app.delete('/api/tables/:id', authenticate, authorize('admin'), tableController.deleteTable);
app.patch('/api/tables/:id/status', authenticate, tableController.updateTableStatus);
app.post('/api/tables/:id/unmerge', authenticate, tableController.unmergeTables);

// Orders
app.post('/api/orders', orderController.createOrder);
app.get('/api/orders/sessions', authenticate, authorize(['admin', 'manager']), orderController.getSessions);
app.get('/api/orders', authenticate, authorize(['admin', 'manager']), orderController.getOrders);
app.get('/api/orders/:id', orderController.getOrderById);
app.patch('/api/orders/:id/status', authenticate, authorize(['admin', 'manager']), orderController.updateOrderStatus);
app.post('/api/orders/:id/bill', authenticate, authorize(['admin', 'manager']), orderController.generateBill);
app.post('/api/orders/:id/bill-single', authenticate, authorize(['admin', 'manager']), orderController.billSingleOrder);
app.post('/api/orders/:id/request-bill', orderController.requestBill);
app.post('/api/orders/:id/add-items', authenticate, orderController.addItemsToOrder);
app.delete('/api/orders/history/clear', authenticate, authorize('admin'), orderController.clearOrderHistory);

// Order Item Cancellation & Complimentary Controls
app.patch('/api/order-items/:id/cancel', authenticate, orderController.cancelOrderItem);
app.patch('/api/order-items/:id/complimentary', authenticate, authorize(['admin', 'manager']), orderController.toggleComplimentaryItem);

// Cancellation Log
app.get('/api/cancellations', authenticate, authorize(['admin', 'manager']), orderController.getCancellationLog);

// KOT
app.get('/api/kot', authenticate, kotController.getKot);
app.get('/api/kot/history', authenticate, kotController.getKotHistory);
app.patch('/api/kot/:id/status', authenticate, kotController.updateKotStatus);
app.delete('/api/kot/history/clear', authenticate, authorize('admin'), orderController.clearKotHistory);

// Multi-KDS Displays & PIN-Secured KDS Portal
app.get('/api/kds/stations-list', authenticate, authorize(['admin', 'manager', 'kitchen']), requireFeature('kds', { allowSuperAdmin: true }), kdsController.getStationsList);
app.get('/api/kds', authenticate, authorize(['admin', 'manager']), requireFeature('kds', { allowSuperAdmin: true }), kdsController.listKdsStations);
app.post('/api/kds/reset-legacy-stations', authenticate, authorize('admin'), requireFeature('kds', { allowSuperAdmin: true }), kdsController.resetLegacyStations);
app.post('/api/kds', authenticate, authorize('admin'), requireFeature('kds', { allowSuperAdmin: true }), kdsController.createKdsStation);
app.put('/api/kds/:id', authenticate, authorize('admin'), requireFeature('kds', { allowSuperAdmin: true }), kdsController.updateKdsStation);
app.delete('/api/kds/:id', authenticate, authorize('admin'), requireFeature('kds', { allowSuperAdmin: true }), kdsController.deleteKdsStation);
app.post('/api/kds/auth/verify-pin', kdsController.verifyKdsPin);
app.get('/api/kds/station/:slug/public-info', requireFeature('kds'), kdsController.getKdsPublicInfo);
app.get('/api/kds/station/:slug/kot', requireFeature('kds'), kdsController.kdsAuth, kdsController.getStationKots);
app.get('/api/kds/station/:slug/history', requireFeature('kds'), kdsController.kdsAuth, kdsController.getStationHistory);
app.patch('/api/kds/station/:slug/kot/:id/status', requireFeature('kds'), kdsController.kdsAuth, kdsController.updateStationKotStatus);

// Analytics
app.get('/api/analytics/comprehensive', authenticate, authorize('admin'), requireFeature('analyticsAi', { allowSuperAdmin: true }), analyticsController.getComprehensiveAnalytics);
app.get('/api/analytics/top-dishes', authenticate, authorize('admin'), requireFeature('analyticsAi', { allowSuperAdmin: true }), analyticsController.getTopDishes);

// Waiters (Admin CRUD & Waiter Self-Service)
app.get('/api/waiters', authenticate, authorize('admin'), requireFeature('waiterPortal', { allowSuperAdmin: true }), waiterController.getWaiters);
app.post('/api/waiters', authenticate, authorize('admin'), requireFeature('waiterPortal', { allowSuperAdmin: true }), waiterController.createWaiter);
app.put('/api/waiters/:id', authenticate, authorize('admin'), requireFeature('waiterPortal', { allowSuperAdmin: true }), waiterController.updateWaiter);
app.delete('/api/waiters/:id', authenticate, authorize('admin'), requireFeature('waiterPortal', { allowSuperAdmin: true }), waiterController.deleteWaiter);
app.get('/api/waiters/my-orders', authenticate, requireFeature('waiterPortal', { allowSuperAdmin: true }), waiterController.getWaiterLiveOrders);

// Billing — get all unbilled orders for a table
app.get('/api/billing/pending', authenticate, authorize(['admin', 'manager']), orderController.getPendingBills);
app.get('/api/billing/:tableId', orderController.getBillingForTable);
app.post('/api/billing/:tableId/generate', authenticate, authorize(['admin', 'manager']), orderController.generateTableBill);
app.post('/api/billing/:tableId/request', orderController.requestBillByTable);

// Customer Reports
app.post('/api/reports', requireFeature('receiptFunnel'), reportController.createReport);
app.get('/api/reports/active', authenticate, authorize(['admin', 'manager']), reportController.getActiveReports);
app.get('/api/reports/history', authenticate, authorize(['admin', 'manager']), reportController.getReportsHistory);
app.delete('/api/reports/history/clear', authenticate, authorize('admin'), reportController.clearReportsHistory);
app.get('/api/reports/table/:tableId', authenticate, authorize(['admin', 'manager']), reportController.getActiveReportsByTable);
app.patch('/api/reports/:id/resolve', authenticate, authorize(['admin', 'manager']), reportController.resolveReport);

// Staff Roster & Attendance & Overtime & Payroll Adjustments/Payouts
app.get('/api/staff/attendance/daily', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.getDailyAttendance);
app.post('/api/staff/attendance/daily', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.markAttendance);
app.get('/api/staff/attendance/monthly', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.getMonthlyAttendanceGrid);
app.get('/api/staff/overtime', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.getOvertimeRecords);
app.post('/api/staff/overtime', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.addOvertime);
app.delete('/api/staff/overtime/:id', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.deleteOvertime);
app.get('/api/staff/adjustments', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.getAdjustments);
app.post('/api/staff/adjustments', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.addAdjustment);
app.delete('/api/staff/adjustments/:id', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.deleteAdjustment);
app.get('/api/staff/roster/summary', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.getMonthRosterSummary);
app.post('/api/staff/payroll/pay', authenticate, authorize('admin'), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.payStaffSalary);
app.delete('/api/staff/payroll/pay/:id', authenticate, authorize('admin'), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.voidStaffPayout);
app.get('/api/staff', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.getAllStaff);
app.post('/api/staff', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.createStaff);
app.get('/api/staff/:id', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.getStaffById);
app.put('/api/staff/:id', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.updateStaff);
app.delete('/api/staff/:id', authenticate, authorize(['admin', 'manager']), requireFeature('staffRoster', { allowSuperAdmin: true }), staffController.deleteStaff);

// Restaurant Settings & Public Digital Receipt / Review Funnel
app.get('/api/settings/billing-config', settingsController.getPublicBillingConfig);
app.get('/api/settings', authenticate, authorize(['admin', 'manager']), settingsController.getSettings);
app.put('/api/settings', authenticate, authorize('admin'), settingsController.updateSettings);
app.post('/api/settings/reset-store-data', authenticate, authorize('admin'), settingsController.resetStoreData);
app.get('/api/public/receipt/:sessionId', requireFeature('receiptFunnel', { allowSuperAdmin: true }), settingsController.getPublicReceipt);
app.post('/api/public/receipt/:sessionId/feedback', requireFeature('receiptFunnel'), settingsController.submitReceiptFeedback);

// Cash Register Shifts & Day-End Z-Report
app.get('/api/shifts/current', authenticate, authorize(['admin', 'manager']), requireFeature('shiftsZreport', { allowSuperAdmin: true }), shiftController.getCurrentShift);
app.post('/api/shifts/open', authenticate, authorize(['admin', 'manager']), requireFeature('shiftsZreport', { allowSuperAdmin: true }), shiftController.openShift);
app.patch('/api/shifts/float', authenticate, authorize(['admin', 'manager']), requireFeature('shiftsZreport', { allowSuperAdmin: true }), shiftController.updateOpeningFloat);
app.post('/api/shifts/payout', authenticate, authorize(['admin', 'manager']), requireFeature('shiftsZreport', { allowSuperAdmin: true }), shiftController.addCashPayout);
app.delete('/api/shifts/payout/:id', authenticate, authorize(['admin', 'manager']), requireFeature('shiftsZreport', { allowSuperAdmin: true }), shiftController.deleteCashPayout);
app.post('/api/shifts/close', authenticate, authorize(['admin', 'manager']), requireFeature('shiftsZreport', { allowSuperAdmin: true }), shiftController.closeShift);
app.get('/api/shifts/history', authenticate, authorize(['admin', 'manager']), requireFeature('shiftsZreport', { allowSuperAdmin: true }), shiftController.getShiftHistory);
app.post('/api/shifts/reset-register', authenticate, authorize('admin'), requireFeature('shiftsZreport', { allowSuperAdmin: true }), shiftController.resetCashRegister);
app.delete('/api/shifts/:id', authenticate, authorize('admin'), requireFeature('shiftsZreport', { allowSuperAdmin: true }), shiftController.deleteShiftHistoryItem);

// --- AI Service Proxy with Resilient Fallbacks --- //
const fetch = (...args) => import('node-fetch').then(({default: fetch}) => fetch(...args));
const AI_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:5000';

app.use('/api/ai', async (req, res) => {
  if (getLicenseConfig(db).features.analyticsAi === false) {
    if (req.path.includes('trending')) return res.json({ success: true, trending: [] });
    if (req.path.includes('recommendations')) return res.json({ success: true, recommendations: [] });
    if (req.path.includes('frequently-with')) return res.json({ success: true, suggestions: [] });
    if (req.path.includes('peak-hours')) return res.json({ success: true, hourlyVolume: new Array(24).fill(0), hasData: false, sampleOrders: 0 });
    return res.status(403).json({ success: false, code: 'FEATURE_DISABLED', message: 'AI Analytics is disabled by Super Admin.' });
  }
  try {
    const url = `${AI_URL}${req.originalUrl.replace('/api/ai', '/ai')}`;
    const options = {
      method: req.method,
      headers: { 'Content-Type': 'application/json' },
    };
    if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
      options.body = JSON.stringify(req.body);
    }
    
    const response = await global.fetch(url, options);
    const data = await response.json();
    res.status(response.status).json(data);
  } catch (error) {
    // Graceful fallback for offline AI service so ordering & menu NEVER fail
    if (req.path.includes('trending')) {
      return res.json({ success: true, trending: [] });
    }
    if (req.path.includes('recommendations')) {
      return res.json({ success: true, recommendations: [] });
    }
    if (req.path.includes('frequently-with')) {
      return res.json({ success: true, suggestions: [] });
    }
    if (req.path.includes('peak-hours')) {
      return res.json({ success: true, hourlyVolume: new Array(24).fill(0), hasData: false, sampleOrders: 0 });
    }
    res.status(200).json({ success: false, message: 'AI Service offline', data: [] });
  }
});

app.use(errorHandler);

const PORT = process.env.PORT || 3000;

const startServer = async () => {
  try {
    if (typeof db.init === 'function') {
      const syncInfo = await db.init();
      console.log(`Database ready (mode: ${syncInfo.mode}, file: ${db.dbPath})`);
    }
  } catch (err) {
    console.error('Database initialization warning:', err);
  }

  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
};

const gracefulShutdown = async (signal) => {
  console.log(`${signal} received, flushing pending DB sync...`);
  if (typeof db.flushTursoSync === 'function') {
    await db.flushTursoSync(5000);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 6000).unref();
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

startServer();
