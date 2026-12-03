import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store';
import ErrorBoundary from './components/common/ErrorBoundary';

import MenuPage from './pages/customer/MenuPage';
import CartPage from './pages/customer/CartPage';
import OrderStatusPage from './pages/customer/OrderStatusPage';
import ReceiptFunnelPage from './pages/customer/ReceiptFunnelPage';

import AdminLogin from './pages/admin/AdminLogin';
import AdminLayout from './pages/admin/AdminLayout';
import DashboardPage from './pages/admin/DashboardPage';
import OrdersPage from './pages/admin/OrdersPage';
import MenuManagementPage from './pages/admin/MenuManagementPage';
import TablesPage from './pages/admin/TablesPage';
import AnalyticsPage from './pages/admin/AnalyticsPage';
import ShiftClosingPage from './pages/admin/ShiftClosingPage';

import KOTBoard from './pages/kitchen/KOTBoard';
import KOTHistory from './pages/kitchen/KOTHistory';
import KdsPinPortal from './pages/kitchen/KdsPinPortal';
import KdsDisplayPage from './pages/kitchen/KdsDisplayPage';

import WaiterDashboard from './pages/waiter/WaiterDashboard';
import WaiterLogin from './pages/waiter/WaiterLogin';

import WaitersPage from './pages/admin/WaitersPage';
import StaffRosterPage from './pages/admin/StaffRosterPage';
import ReportsPage from './pages/admin/ReportsPage';
import CancellationLogPage from './pages/admin/CancellationLogPage';
import TaxSettingsPage from './pages/admin/TaxSettingsPage';
import KdsManagementPage from './pages/admin/KdsManagementPage';
import SuperAdminLogin from './pages/superadmin/SuperAdminLogin';
import SuperAdminDashboard from './pages/superadmin/SuperAdminDashboard';

const ProtectedRoute = ({ children, roles, loginPath = '/admin/login' }) => {
  const { token, role } = useAuthStore();
  if (!token) return <Navigate to={loginPath} />;
  if (roles && !roles.includes(role)) return <Navigate to="/" />;
  return children;
};

function App() {
  return (
    <ErrorBoundary>
      <Router>
        <Routes>
          {/* Customer Portal */}
          <Route path="/menu" element={<MenuPage />} />
          <Route path="/menu/:tableId" element={<MenuPage />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/order-status/:orderId" element={<OrderStatusPage />} />
          <Route path="/receipt/:sessionId" element={<ReceiptFunnelPage />} />

          {/* Super Admin Master Console */}
          <Route path="/super-admin/login" element={<SuperAdminLogin />} />
          <Route path="/super-admin" element={
            <ProtectedRoute roles={['superadmin']} loginPath="/super-admin/login">
              <SuperAdminDashboard />
            </ProtectedRoute>
          } />

          {/* Admin Portal (accessible to admin, manager & superadmin) */}
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin" element={
            <ProtectedRoute roles={['admin', 'manager', 'superadmin']}>
              <AdminLayout />
            </ProtectedRoute>
          }>
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="billing" element={<Navigate to="/admin/tables" replace />} />
            <Route path="menu" element={<MenuManagementPage />} />
            <Route path="tables" element={<TablesPage />} />
            <Route path="staff-roster" element={<StaffRosterPage />} />
            <Route path="waiters" element={<WaitersPage />} />
            <Route path="analytics" element={<AnalyticsPage />} />
            <Route path="kot-history" element={<KOTHistory />} />
            <Route path="kds" element={<KdsManagementPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="cancellations" element={<CancellationLogPage />} />
            <Route path="shifts" element={<ShiftClosingPage />} />
            <Route path="taxes" element={<TaxSettingsPage />} />
          </Route>

          {/* Kitchen Portal */}
          <Route path="/kitchen" element={
            <ProtectedRoute roles={['admin', 'kitchen', 'superadmin']}>
              <KOTBoard />
            </ProtectedRoute>
          } />
          <Route path="/kitchen/history" element={
            <ProtectedRoute roles={['admin', 'kitchen', 'superadmin']}>
              <KOTHistory />
            </ProtectedRoute>
          } />
          
          {/* Standalone Multi-KDS PIN Portal & Station Displays */}
          <Route path="/kds" element={<KdsPinPortal />} />
          <Route path="/kds/pin" element={<KdsPinPortal />} />
          <Route path="/kds/:slug" element={<KdsDisplayPage />} />

          {/* Waiter Portal */}
          <Route path="/waiter/login" element={<WaiterLogin />} />
          <Route path="/waiter" element={<WaiterDashboard />} />
          
          <Route path="/" element={<Navigate to="/menu" replace />} />
        </Routes>
      </Router>
    </ErrorBoundary>
  );
}

export default App;
