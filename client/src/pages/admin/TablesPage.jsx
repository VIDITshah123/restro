import { useState, useEffect, useCallback, useRef } from 'react';
import { useOutletContext } from 'react-router-dom';
import api from '../../api';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Download, Trash2, ShoppingBag, Plus, Grid3x3, Users, Layers,
  GitMerge, X, AlertCircle, Check, Utensils, Receipt, Bell, Bike, ArrowRightLeft, Pencil
} from 'lucide-react';
import AppDialog, { useDialog } from '../../components/AppDialog';
import PlaceOrderModal from '../../components/admin/PlaceOrderModal';
import TableBillingModal from '../../components/admin/TableBillingModal';
import { io } from 'socket.io-client';

const STATUS_CONFIG = {
  free:     { label: 'Free',         color: 'green',  bg: 'bg-green-500/10',  border: 'border-green-500/20',  text: 'text-green-400',  dot: 'bg-green-500'  },
  occupied: { label: 'Guests Seated',color: 'amber',  bg: 'bg-amber-500/10',  border: 'border-amber-500/30',  text: 'text-amber-400',  dot: 'bg-amber-500'  },
  hold:     { label: 'Active Order', color: 'red',    bg: 'bg-red-500/10',    border: 'border-red-500/20',    text: 'text-red-400',    dot: 'bg-red-500'    },
};

const CAPACITIES = [2, 4, 6, 8];

const TablesPage = () => {
  const { license, refreshRestaurantSettings } = useOutletContext() || {};
  const maxTablesLimit = license?.limits?.maxTables ?? null;
  const qrMenuEnabled = license?.features?.qrMenu !== false;
  const onlineDeliveryEnabled = license?.features?.onlineDelivery !== false;
  const [tables, setTables] = useState([]);
  const [groups, setGroups] = useState([]);
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterGroup, setFilterGroup] = useState('all');
  const [filterCapacity, setFilterCapacity] = useState('all');
  const [isPlaceOrderOpen, setIsPlaceOrderOpen] = useState(false);
  const [selectedTableForOrder, setSelectedTableForOrder] = useState(null);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [showAddTableModal, setShowAddTableModal] = useState(false);
  const [newTableNumber, setNewTableNumber] = useState('');
  const [newTableCapacity, setNewTableCapacity] = useState(4);
  const [newTableGroupId, setNewTableGroupId] = useState('');
  const [newTableSlug, setNewTableSlug] = useState('');
  const [mergeTable1, setMergeTable1] = useState('');
  const [mergeTable2, setMergeTable2] = useState('');
  const [mergeError, setMergeError] = useState('');
  const [addTableError, setAddTableError] = useState('');
  const { showAlert, showConfirm, dialogState, closeDialog } = useDialog();
  const socketRef = useRef(null);

  // Merged Billing State
  const [pendingTablesMap, setPendingTablesMap] = useState({});
  const [directOrders, setDirectOrders] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [isBillingModalOpen, setIsBillingModalOpen] = useState(false);
  const [selectedBillingTarget, setSelectedBillingTarget] = useState(null);
  const [billingDetail, setBillingDetail] = useState(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [activeReports, setActiveReports] = useState([]);
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [printBill, setPrintBill] = useState(false);
  const [settledReceipt, setSettledReceipt] = useState(null);

  // Table Transfer State
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferSourceTable, setTransferSourceTable] = useState(null);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [transferError, setTransferError] = useState('');

  // Edit Table State (Admin, only when Free)
  const [showEditTableModal, setShowEditTableModal] = useState(false);
  const [editingTable, setEditingTable] = useState(null);
  const [editTableForm, setEditTableForm] = useState({ table_number: '', capacity: 4, group_id: '', custom_slug: '' });
  const [editTableError, setEditTableError] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const loadBillRequests = () => {
    try { return new Set(JSON.parse(localStorage.getItem('billRequestedTables') || '[]')); }
    catch { return new Set(); }
  };
  const [billRequestedTables, setBillRequestedTables] = useState(loadBillRequests);

  const persistBillRequests = (tableSet) => {
    localStorage.setItem('billRequestedTables', JSON.stringify([...tableSet]));
    window.dispatchEvent(new Event('billRequestsUpdated'));
  };

  const addNotification = (message) => {
    const id = Date.now();
    setNotifications(prev => [...prev, { id, message }]);
    setTimeout(() => setNotifications(prev => prev.filter(n => n.id !== id)), 4500);
  };

  const fetchTables = useCallback(async () => {
    try {
      const res = await api.get('/tables');
      setTables(res.data.data || []);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const fetchGroups = useCallback(async () => {
    try {
      const res = await api.get('/table-groups');
      setGroups(res.data.data || []);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const fetchPendingBilling = useCallback(async () => {
    try {
      const res = await api.get('/billing/pending');
      const data = res.data.data || { tables: [], directOrders: [] };
      const pMap = {};
      (data.tables || []).forEach(t => {
        pMap[t.id] = t;
      });
      setPendingTablesMap(pMap);
      setDirectOrders(data.directOrders || []);

      setBillRequestedTables(prev => {
        const occupiedIds = new Set((data.tables || []).map(t => t.id));
        const occupiedNames = new Set((data.tables || []).map(t => t.table_number));
        const next = new Set([...prev].filter(id => occupiedIds.has(id) || occupiedNames.has(id)));
        if (next.size !== prev.size) persistBillRequests(next);
        return next;
      });
    } catch (err) {
      console.error('Error fetching pending billing data:', err);
    }
  }, []);

  useEffect(() => {
    fetchTables();
    fetchGroups();
    fetchPendingBilling();
  }, [fetchTables, fetchGroups, fetchPendingBilling]);

  // Real-time socket & fallback polling
  useEffect(() => {
    const syncBillRequests = () => setBillRequestedTables(loadBillRequests());
    window.addEventListener('storage', syncBillRequests);
    window.addEventListener('billRequestsUpdated', syncBillRequests);

    const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
    const socket = io(`${SOCKET_URL}/admin`);
    socketRef.current = socket;

    socket.on('table:statusChanged', ({ tableId, status }) => {
      setTables(prev => prev.map(t =>
        t.id === tableId || t.id === parseInt(tableId)
          ? { ...t, status: status || t.status, is_occupied: status === 'free' ? 0 : 1 }
          : t
      ));
      fetchPendingBilling();
    });

    socket.on('table:merged', ({ tableId1, tableId2 }) => {
      setTables(prev => prev.map(t =>
        t.id === tableId2 || t.id === parseInt(tableId2) ? { ...t, merged_with_id: parseInt(tableId1) } : t
      ));
      fetchTables();
      fetchPendingBilling();
    });

    socket.on('table:unmerged', ({ tableId }) => {
      setTables(prev => prev.map(t =>
        (t.id === tableId || t.id === parseInt(tableId) || t.merged_with_id === tableId || t.merged_with_id === parseInt(tableId))
          ? { ...t, merged_with_id: null }
          : t
      ));
      fetchTables();
      fetchPendingBilling();
    });

    socket.on('notification:bill_request', (data) => {
      setBillRequestedTables(prev => {
        const next = new Set(prev);
        next.add(data.tableId || data.tableNumber);
        persistBillRequests(next);
        return next;
      });
      addNotification(`Table ${data.tableNumber || data.tableId} requested bill!`);
    });

    socket.on('kot:new', () => {
      fetchTables();
      fetchPendingBilling();
    });

    socket.on('order:billed', () => {
      fetchTables();
      fetchPendingBilling();
    });

    socket.on('table:transferred', () => {
      fetchTables();
      fetchPendingBilling();
    });

    const interval = setInterval(fetchPendingBilling, 15000);

    const handlePageHide = () => {
      if (socketRef.current) socketRef.current.disconnect();
    };
    const handlePageShow = (e) => {
      if (e.persisted && socketRef.current) {
        socketRef.current.connect();
        fetchTables();
        fetchPendingBilling();
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      clearInterval(interval);
      window.removeEventListener('storage', syncBillRequests);
      window.removeEventListener('billRequestsUpdated', syncBillRequests);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      socket.disconnect();
    };
  }, [fetchTables, fetchPendingBilling]);

  // Filtered tables
  const filteredTables = tables.filter(t => {
    if (filterStatus !== 'all' && (t.status || 'free') !== filterStatus) return false;
    if (filterGroup !== 'all' && String(t.group_id) !== String(filterGroup)) return false;
    if (filterCapacity !== 'all' && String(t.capacity) !== String(filterCapacity)) return false;
    return true;
  });

  const counts = {
    free: tables.filter(t => (t.status || 'free') === 'free').length,
    occupied: tables.filter(t => t.status === 'occupied').length,
    hold: tables.filter(t => t.status === 'hold').length,
    total: tables.length,
  };

  // Create Table
  const createTable = async (e) => {
    e.preventDefault();
    setAddTableError('');
    if (!newTableNumber.trim()) { setAddTableError('Table number is required.'); return; }
    try {
      await api.post('/tables', {
        table_number: newTableNumber.trim(),
        capacity: newTableCapacity,
        group_id: newTableGroupId || null,
        custom_slug: newTableSlug.trim(),
      });
      setNewTableNumber(''); setNewTableCapacity(4); setNewTableGroupId(''); setNewTableSlug('');
      setShowAddTableModal(false);
      fetchTables();
      refreshRestaurantSettings?.();
    } catch (err) {
      setAddTableError(err.response?.data?.message || 'Error creating table.');
    }
  };

  // Create Group
  const createGroup = async () => {
    const name = window.prompt('Enter group name (e.g. Indoor Dining, 1st Floor):');
    if (!name?.trim()) return;
    try {
      await api.post('/table-groups', { name: name.trim() });
      fetchGroups();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Error creating group.', { title: 'Error', danger: true });
    }
  };

  // Delete Group
  const deleteGroup = async (group) => {
    const confirmed = await showConfirm(`Delete group "${group.name}"?`, { title: 'Delete Group', danger: true, confirmLabel: 'Delete' });
    if (!confirmed) return;
    try {
      await api.delete(`/table-groups/${group.id}`);
      fetchGroups();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Error deleting group.', { title: 'Error', danger: true });
    }
  };

  // Delete Table
  const handleDeleteTable = async (table) => {
    const confirmed = await showConfirm(`Delete ${table.table_number}? This will remove the table from active lists while preserving all past order, billing, and report records.`, {
      title: 'Delete Table', danger: true, confirmLabel: 'Delete Table'
    });
    if (!confirmed) return;
    try {
      const res = await api.delete(`/tables/${table.id}`);
      await showAlert(res.data?.message || 'Table deleted successfully. Past records preserved.', { title: 'Table Deleted' });
      fetchTables();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Error deleting table.', { title: 'Error', danger: true });
    }
  };

  // Update table status
  const updateStatus = async (table, status) => {
    try {
      await api.patch(`/tables/${table.id}/status`, { status });
      setTables(prev => prev.map(t => t.id === table.id ? { ...t, status } : t));
      fetchPendingBilling();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Error updating table status.', { title: 'Error', danger: true });
    }
  };

  // Merge tables
  const handleMerge = async () => {
    setMergeError('');
    if (!mergeTable1 || !mergeTable2) { setMergeError('Please select both tables.'); return; }
    if (mergeTable1 === mergeTable2) { setMergeError('Cannot merge a table with itself.'); return; }
    const t1 = tables.find(t => String(t.id) === String(mergeTable1));
    const t2 = tables.find(t => String(t.id) === String(mergeTable2));
    if (t1 && t2 && (t1.group_id || null) !== (t2.group_id || null)) {
      setMergeError('Tables from different groups cannot be merged.');
      return;
    }
    try {
      await api.post('/tables/merge', { tableId1: parseInt(mergeTable1), tableId2: parseInt(mergeTable2) });
      setShowMergeModal(false);
      setMergeTable1(''); setMergeTable2('');
      fetchTables();
    } catch (err) {
      setMergeError(err.response?.data?.message || 'Error merging tables.');
    }
  };

  // Unmerge table
  const handleUnmerge = async (table) => {
    const confirmed = await showConfirm(`Unmerge ${table.table_number}?`, { title: 'Unmerge Table', confirmLabel: 'Unmerge' });
    if (!confirmed) return;
    try {
      await api.post(`/tables/${table.id}/unmerge`);
      fetchTables();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Error unmerging table.', { title: 'Error', danger: true });
    }
  };

  // Open order modal for specific table (redirects merged table to primary table)
  const openOrderForTable = (table) => {
    const primaryTable = table.merged_with_id
      ? (tables.find(t => t.id === table.merged_with_id) || table)
      : table;
    setSelectedTableForOrder(primaryTable);
    setIsPlaceOrderOpen(true);
  };

  // Open billing modal for table (redirects merged table to primary table)
  const openTableBilling = async (table) => {
    const targetTable = table.merged_with_id
      ? (tables.find(t => t.id === table.merged_with_id) || table)
      : table;
    setSettledReceipt(null);
    setSelectedBillingTarget({ type: 'table', id: targetTable.id, data: targetTable });
    setBillingDetail(null);
    setActiveReports([]);
    setIsBillingModalOpen(true);
    setBillingLoading(true);
    try {
      const [res, reportsRes] = await Promise.all([
        api.get(`/billing/${targetTable.id}`),
        api.get(`/reports/table/${targetTable.id}`)
      ]);
      setBillingDetail({
        ...res.data.data,
        tableLabel: targetTable.table_number,
        orderType: 'dine_in',
        tableStatus: targetTable.status,
      });
      setActiveReports(reportsRes.data.data || []);
    } catch (err) {
      console.error('Error loading table billing details:', err);
      await showAlert('Failed to load billing details.', { title: 'Error', danger: true });
      setIsBillingModalOpen(false);
    } finally {
      setBillingLoading(false);
    }
  };

  // Open billing modal for takeaway / delivery direct order
  const openDirectOrderBilling = async (order) => {
    setSettledReceipt(null);
    setSelectedBillingTarget({ type: 'order', id: order.id, data: order });
    setActiveReports([]);
    let billingConfig = null;
    try {
      const cfgRes = await api.get('/settings/billing-config');
      billingConfig = cfgRes.data?.data || null;
    } catch {}
    setBillingLoading(false);
    setBillingDetail({
      orders: [order],
      subtotal: order.total_amount,
      grandTotal: order.total_amount,
      billingConfig,
      tableLabel: order.table_number,
      orderType: order.order_type,
      onlinePlatform: order.online_platform,
      customerName: order.customer_name,
      customerPhone: order.customer_phone,
      customerAddress: order.customer_address
    });
    setIsBillingModalOpen(true);
  };

  const closeBillingModal = () => {
    setIsBillingModalOpen(false);
    setSelectedBillingTarget(null);
    setBillingDetail(null);
    setActiveReports([]);
    setSettledReceipt(null);
  };

  const handleToggleComplimentary = async (item) => {
    let reason = '';
    if (!item.is_complimentary) {
      reason = window.prompt(`Enter mandatory reason to mark "${item.name}" complimentary (e.g. Owner Comp, Kitchen Delay):`);
      if (!reason || !reason.trim()) return;
    }
    try {
      await api.patch(`/order-items/${item.id}/complimentary`, {
        isComplimentary: !item.is_complimentary,
        reason: reason.trim()
      });
      if (selectedBillingTarget?.type === 'table') {
        const res = await api.get(`/billing/${selectedBillingTarget.id}`);
        setBillingDetail(prev => ({ ...prev, ...res.data.data }));
      }
      fetchPendingBilling();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to update complimentary item.', { title: 'Error', danger: true });
    }
  };

  const handleGenerateBill = async (discountPayload = {}) => {
    if (!selectedBillingTarget) return;

    const label = billingDetail?.tableLabel || 'this order';
    const confirmed = await showConfirm(
      `Generate bill for ${label} via ${paymentMethod}?`,
      { title: 'Generate Bill', confirmLabel: 'Generate Bill' }
    );
    if (!confirmed) return;

    try {
      let res;
      if (selectedBillingTarget.type === 'table') {
        res = await api.post(`/billing/${selectedBillingTarget.id}/generate`, {
          payment_method: paymentMethod,
          printBill,
          ...discountPayload
        });
        setBillRequestedTables(prev => {
          const next = new Set(prev);
          next.delete(selectedBillingTarget.id);
          next.delete(selectedBillingTarget.data?.table_number);
          persistBillRequests(next);
          return next;
        });
      } else {
        res = await api.post(`/orders/${selectedBillingTarget.id}/bill-single`, {
          payment_method: paymentMethod,
          printBill,
          ...discountPayload
        });
      }

      if (printBill) {
        window.print();
      }

      setSettledReceipt({
        sessionId: res.data.sessionId,
        tableLabel: label,
        grandTotal: res.data.grandTotal ?? billingDetail?.grandTotal ?? 0,
        subtotal: res.data.subtotal ?? billingDetail?.subtotal ?? billingDetail?.grandTotal ?? 0,
        discountAmount: res.data.discountAmount || 0,
        taxAmount: res.data.taxAmount || 0,
        taxBreakdown: res.data.taxBreakdown || [],
        paymentMethod,
        customerPhone: billingDetail?.customerPhone || '',
        customerName: billingDetail?.customerName || '',
        orders: billingDetail?.orders || [],
        restaurantName: billingDetail?.billingConfig?.restaurantName || 'Yummy Bites',
        gstin: billingDetail?.billingConfig?.gstin || '',
        placedAt: billingDetail?.orders?.[0]?.placed_at || new Date().toISOString()
      });
      fetchTables();
      fetchPendingBilling();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to generate bill. Please try again.', { title: 'Error', danger: true });
    }
  };

  // Transfer Session to Another Table
  const openTransferModal = (table) => {
    const primary = table.merged_with_id
      ? (tables.find(t => t.id === table.merged_with_id) || table)
      : table;
    setTransferSourceTable(primary);
    setTransferTargetId('');
    setTransferError('');
    setShowTransferModal(true);
  };

  const handleTransferTable = async () => {
    setTransferError('');
    if (!transferSourceTable || !transferTargetId) {
      setTransferError('Please select a target table.');
      return;
    }
    try {
      const res = await api.post('/tables/transfer', {
        sourceTableId: transferSourceTable.id,
        targetTableId: parseInt(transferTargetId)
      });
      setShowTransferModal(false);
      setTransferSourceTable(null);
      setTransferTargetId('');
      fetchTables();
      fetchPendingBilling();
      await showAlert(res.data?.message || 'Table session transferred!', { title: 'Session Moved ✓' });
    } catch (err) {
      setTransferError(err.response?.data?.message || 'Failed to transfer table.');
    }
  };

  const openEditTableModal = (table) => {
    if ((table.status || 'free') !== 'free') return;
    setEditingTable(table);
    setEditTableForm({
      table_number: table.table_number || '',
      capacity: table.capacity || 4,
      group_id: table.group_id ? String(table.group_id) : '',
      custom_slug: ''
    });
    setEditTableError('');
    setShowEditTableModal(true);
  };

  const handleUpdateTable = async (e) => {
    e.preventDefault();
    if (!editingTable) return;
    setEditTableError('');
    if (!editTableForm.table_number.trim()) {
      setEditTableError('Table name / number is required.');
      return;
    }
    setEditSaving(true);
    try {
      await api.put(`/tables/${editingTable.id}`, {
        table_number: editTableForm.table_number.trim(),
        capacity: Math.max(1, parseInt(editTableForm.capacity) || 4),
        group_id: editTableForm.group_id ? parseInt(editTableForm.group_id) : null,
        custom_slug: editTableForm.custom_slug.trim() || undefined
      });
      setShowEditTableModal(false);
      setEditingTable(null);
      fetchTables();
      fetchGroups();
    } catch (err) {
      setEditTableError(err.response?.data?.message || 'Failed to update table.');
    } finally {
      setEditSaving(false);
    }
  };

  // Download QR
  const downloadQR = async (table) => {
    try {
      if (!table.qr_code_url) throw new Error('No QR code URL');
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = table.qr_code_url; });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      canvas.width = 300; canvas.height = 400;
      ctx.fillStyle = '#0f0f0f'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 24px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(table.table_number, canvas.width / 2, 40);
      ctx.drawImage(img, 50, 60, 200, 200);
      ctx.font = '14px sans-serif'; ctx.fillStyle = '#aaaaaa';
      ctx.fillText('Scan QR to view menu', canvas.width / 2, 290);
      ctx.font = 'bold 16px sans-serif'; ctx.fillStyle = '#F59E0B';
      ctx.fillText('Yummy Bites', canvas.width / 2, 370);
      const link = document.createElement('a');
      link.download = `${table.table_number.replace(/\s+/g, '-').toLowerCase()}-qr.png`;
      link.href = canvas.toDataURL('image/png'); link.click();
    } catch {
      await showAlert('Failed to download QR code.', { title: 'Error', danger: true });
    }
  };

  const mergableStatuses = ['free', 'occupied'];

  return (
    <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] text-gray-200">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap justify-between items-start mb-6 gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight">
            Tables & Billing
          </h1>
          <p className="text-gray-500 text-sm mt-1 flex flex-wrap gap-3">
            <span className="text-green-400 font-bold">{counts.free} free</span>
            <span className="text-gray-600">·</span>
            <span className="text-amber-400 font-bold">{counts.occupied} guests seated</span>
            <span className="text-gray-600">·</span>
            <span className="text-red-400 font-bold">{counts.hold} active orders</span>
            <span className="text-gray-600">·</span>
            <span className="text-gray-500">{counts.total} total</span>
            {maxTablesLimit !== null && (
              <>
                <span className="text-gray-600">·</span>
                <span className={`font-bold ${counts.total >= maxTablesLimit ? 'text-red-400' : 'text-violet-300'}`}>
                  Limit: {counts.total}/{maxTablesLimit}
                </span>
              </>
            )}
            {directOrders.length > 0 && (
              <>
                <span className="text-gray-600">·</span>
                <span className="text-purple-400 font-bold">{directOrders.length} takeaway/delivery pending</span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setIsPlaceOrderOpen(true)}
            className="flex items-center gap-2 bg-[#0f0f0f] border border-amber-500/40 hover:bg-amber-500/10 text-amber-400 font-bold px-4 py-2.5 rounded-xl transition-all text-sm uppercase tracking-wider cursor-pointer">
            <ShoppingBag size={15} /> {onlineDeliveryEnabled ? 'Takeaway / Delivery' : 'Create Order'}
          </button>
          <button onClick={() => setShowMergeModal(true)}
            className="flex items-center gap-2 bg-[#0f0f0f] border border-blue-500/30 hover:bg-blue-500/10 text-blue-400 font-bold px-4 py-2.5 rounded-xl transition-all text-sm uppercase tracking-wider cursor-pointer">
            <GitMerge size={15} /> Merge Tables
          </button>
          <button onClick={createGroup}
            className="flex items-center gap-2 bg-[#0f0f0f] border border-purple-500/30 hover:bg-purple-500/10 text-purple-400 font-bold px-4 py-2.5 rounded-xl transition-all text-sm uppercase tracking-wider cursor-pointer">
            <Layers size={15} /> Add Group
          </button>
          <button
            type="button"
            disabled={maxTablesLimit !== null && counts.total >= maxTablesLimit}
            title={maxTablesLimit !== null && counts.total >= maxTablesLimit ? `Table limit reached (${counts.total}/${maxTablesLimit})` : 'Create a new dining table'}
            onClick={() => { setAddTableError(''); setShowAddTableModal(true); }}
            className="flex items-center gap-2 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-bold px-5 py-2.5 rounded-xl shadow-[0_0_15px_rgba(245,158,11,0.2)] hover:shadow-[0_0_25px_rgba(245,158,11,0.35)] transition-all text-sm uppercase tracking-wider cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
            <Plus size={16} strokeWidth={2.5} /> {maxTablesLimit !== null && counts.total >= maxTablesLimit ? `Limit (${counts.total}/${maxTablesLimit})` : 'Add Table'}
          </button>
        </div>
      </motion.div>

      {!qrMenuEnabled && (
        <div className="mb-5 bg-violet-500/10 border border-violet-500/25 rounded-2xl px-4 py-3 text-xs text-violet-200 flex items-center justify-between gap-3">
          <span>QR Code Customer Menu is currently disabled by Super Admin — table QR codes and customer ordering links are hidden.</span>
        </div>
      )}

      {/* Groups Summary */}
      {groups.length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {groups.map(g => (
            <div key={g.id} className="flex items-center gap-2 bg-[#141414] border border-white/5 rounded-xl px-3 py-1.5 text-xs">
              <Layers size={12} className="text-purple-400" />
              <span className="text-gray-300 font-medium">{g.name}</span>
              <span className="text-gray-600">({tables.filter(t => t.group_id === g.id).length})</span>
              <button onClick={() => deleteGroup(g)} className="text-red-400/40 hover:text-red-400 ml-1 cursor-pointer transition-colors">
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Filter Bar */}
      <div className="mb-6 flex flex-wrap gap-3 items-center">
        {/* Status filter */}
        <div className="flex gap-1 bg-[#0f0f0f] border border-white/5 rounded-xl p-1 overflow-x-auto max-w-full">
          {[{ value: 'all', label: 'All' }, { value: 'free', label: '🟢 Free' }, { value: 'occupied', label: '🟡 Seated' }, { value: 'hold', label: '🔴 Active' }].map(opt => (
            <button key={opt.value} onClick={() => setFilterStatus(opt.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${filterStatus === opt.value ? 'bg-amber-500 text-black' : 'text-gray-500 hover:text-gray-200'}`}>
              {opt.label}
            </button>
          ))}
        </div>

        {/* Group filter */}
        {groups.length > 0 && (
          <div className="flex items-center gap-2">
            <Layers size={14} className="text-gray-500" />
            <select value={filterGroup} onChange={e => setFilterGroup(e.target.value)}
              className="bg-[#0f0f0f] border border-white/10 text-gray-300 text-xs rounded-xl px-3 py-2 outline-none focus:border-amber-500/50">
              <option value="all">All Groups</option>
              {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
              <option value="">No Group</option>
            </select>
          </div>
        )}

        {/* Capacity filter */}
        <div className="flex items-center gap-2">
          <Users size={14} className="text-gray-500" />
          <div className="flex gap-1">
            {['all', '2', '4', '6', '8'].map(c => (
              <button key={c} onClick={() => setFilterCapacity(c)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${filterCapacity === c ? 'bg-amber-500 text-black' : 'bg-[#0f0f0f] border border-white/5 text-gray-500 hover:text-gray-200'}`}>
                {c === 'all' ? 'All' : `${c}👥`}
              </button>
            ))}
          </div>
        </div>

        {(filterStatus !== 'all' || filterGroup !== 'all' || filterCapacity !== 'all') && (
          <button onClick={() => { setFilterStatus('all'); setFilterGroup('all'); setFilterCapacity('all'); }}
            className="text-xs text-gray-500 hover:text-gray-300 flex items-center gap-1 cursor-pointer">
            <X size={12} /> Clear filters
          </button>
        )}
      </div>

      {/* Pending Takeaway & Delivery Bills */}
      {directOrders.length > 0 && (
        <div className="mb-6 bg-[#0f0f0f] border border-purple-500/20 rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Receipt size={16} className="text-amber-500" />
              <h2 className="text-xs font-black uppercase tracking-widest text-gray-200">
                Pending Takeaway & Delivery Bills
              </h2>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-bold">
                {directOrders.length} Pending
              </span>
            </div>
            <span className="text-[11px] text-gray-500 hidden sm:inline">Click any order card to inspect & generate bill</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {directOrders.map(order => {
              const isTakeaway = order.order_type === 'takeaway';
              return (
                <button
                  key={`direct-${order.id}`}
                  onClick={() => openDirectOrderBilling(order)}
                  className="text-left bg-[#141414] hover:bg-[#1a1a1a] border border-white/10 hover:border-amber-500/40 rounded-xl p-3.5 transition-all cursor-pointer group"
                >
                  <div className="flex justify-between items-center mb-1.5">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-gray-200 group-hover:text-amber-300 transition-colors">
                      {isTakeaway ? (
                        <ShoppingBag size={14} className="text-purple-400" />
                      ) : (
                        <Bike size={14} className="text-orange-400" />
                      )}
                      {order.table_number}
                    </span>
                    <span className="text-sm font-black text-amber-500">₹{order.total_amount}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-gray-400">
                    <span>Order #{order.order_number || order.id}</span>
                    {order.online_platform && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-bold">
                        {order.online_platform}
                      </span>
                    )}
                  </div>
                  {order.customer_name && (
                    <p className="text-[11px] text-gray-500 truncate mt-1">👤 {order.customer_name}</p>
                  )}
                  <div className="mt-2 pt-2 border-t border-white/5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-400/80 group-hover:text-amber-400">
                    <span>Generate Bill</span>
                    <Receipt size={12} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Tables Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {filteredTables.map((table, idx) => {
          const st = table.status || 'free';
          const sc = STATUS_CONFIG[st] || STATUS_CONFIG.free;
          const mergedWithTable = table.merged_with_id ? tables.find(t => t.id === table.merged_with_id) : null;
          const mergedChildren = tables.filter(t => t.merged_with_id === table.id);
          const isMergedInto = mergedChildren.length > 0;
          const effectivePrimaryId = mergedWithTable ? mergedWithTable.id : table.id;
          const rawPending = pendingTablesMap[effectivePrimaryId];
          const pendingInfo = rawPending && (rawPending.order_count || 0) > 0 ? rawPending : null;
          const isBillRequested = billRequestedTables.has(effectivePrimaryId) || billRequestedTables.has(mergedWithTable?.table_number || table.table_number);
          const hasBillableOrders = Boolean(pendingInfo) || st === 'hold';

          return (
            <motion.div key={table.id}
              initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: idx * 0.03 }}
              className={`bg-[#0f0f0f] rounded-2xl border p-4 flex flex-col transition-all ${
                isBillRequested
                  ? 'border-red-500/60 shadow-[0_0_20px_rgba(239,68,68,0.15)]'
                  : `${sc.border} ${sc.bg}/5`
              }`}>

              {/* Top: Status icon + badges */}
              <div className="flex justify-between items-start mb-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${sc.bg} border ${sc.border}`}>
                  <Grid3x3 size={18} className={sc.text} strokeWidth={1.5} />
                </div>
                <div className="flex flex-col items-end gap-1">
                  {isBillRequested && (
                    <span className="px-2 py-0.5 bg-red-500 text-white text-[10px] font-black rounded-full uppercase tracking-wider animate-pulse">
                      Bill Requested!
                    </span>
                  )}
                  {table.group_name && (
                    <span className="px-2 py-0.5 bg-purple-500/10 border border-purple-500/20 text-purple-400 text-[10px] font-bold rounded-full uppercase tracking-wider">
                      {table.group_name}
                    </span>
                  )}
                  {table.capacity && (
                    <span className="flex items-center gap-1 px-2 py-0.5 bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold rounded-full">
                      <Users size={9} /> {table.capacity}
                    </span>
                  )}
                </div>
              </div>

              {/* Table name & live bill badge */}
              <div className="flex items-center justify-between gap-2 mb-1">
                <h3 className="text-base font-bold text-gray-100">{table.table_number}</h3>
                {pendingInfo && (
                  <span className="text-xs font-black text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-lg">
                    ₹{pendingInfo.total_amount || 0}
                  </span>
                )}
              </div>

              {/* Status pill */}
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider w-fit flex items-center gap-1.5 ${sc.bg} ${sc.text} border ${sc.border}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${sc.dot} ${st === 'hold' ? 'animate-pulse' : ''}`} />
                  {sc.label}
                </span>
                {pendingInfo && (
                  <span className="text-[10px] text-gray-500 font-medium">
                    {pendingInfo.order_count} order(s)
                  </span>
                )}
              </div>

              {/* Merged badge */}
              {mergedWithTable && (
                <div className="mb-2 text-[10px] text-blue-400 bg-blue-500/10 border border-blue-500/20 rounded-lg px-2 py-1 flex items-center gap-1">
                  <GitMerge size={10} /> Merged into {mergedWithTable.table_number} (Primary)
                </div>
              )}
              {isMergedInto && (
                <div className="mb-2 text-[10px] text-blue-400 bg-blue-500/10 border border-blue-500/20 rounded-lg px-2 py-1 flex items-center gap-1">
                  <GitMerge size={10} /> Primary for: {mergedChildren.map(c => c.table_number).join(', ')}
                </div>
              )}

              {/* QR & Menu URL (only shown when QR Code Menu feature is enabled) */}
              {qrMenuEnabled && table.qr_code_url && (
                <div className="flex flex-col items-center mb-3">
                  <div className="bg-white rounded-xl p-1.5 mb-1.5">
                    <img src={table.qr_code_url} alt={`QR for ${table.table_number}`} className="w-20 h-20" />
                  </div>
                  <a
                    href={`/menu/${table.slug || table.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[10px] font-mono text-amber-500/80 hover:text-amber-400 bg-white/5 border border-white/5 hover:border-amber-500/30 rounded-lg px-2 py-0.5 max-w-[180px] truncate transition-all text-center"
                    title={`${window.location.origin}/menu/${table.slug || table.id}`}
                  >
                    /menu/{table.slug || table.id} ↗
                  </a>
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-col gap-2 mt-auto">
                <button onClick={() => openOrderForTable(table)}
                  className="w-full bg-amber-500/10 text-amber-500 border border-amber-500/20 font-bold text-xs py-2 rounded-xl hover:bg-amber-500/20 transition-colors flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer">
                  <Utensils size={12} /> {mergedWithTable ? `Order → ${mergedWithTable.table_number}` : 'Place Order'}
                </button>

                {/* Billing CTA when table has active/pending orders */}
                {hasBillableOrders && (
                  <button
                    onClick={() => openTableBilling(table)}
                    className={`w-full font-black text-xs py-2.5 rounded-xl transition-all flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer ${
                      isBillRequested
                        ? 'bg-red-500 hover:bg-red-600 text-white shadow-[0_0_15px_rgba(239,68,68,0.3)] animate-pulse'
                        : 'bg-gradient-to-r from-amber-600 to-amber-500 text-black shadow-[0_0_12px_rgba(245,158,11,0.2)] hover:shadow-[0_0_18px_rgba(245,158,11,0.35)]'
                    }`}
                  >
                    <Receipt size={13} />
                    {mergedWithTable
                      ? `Bill ${mergedWithTable.table_number} (₹${pendingInfo?.total_amount || 0})`
                      : pendingInfo
                        ? `View & Bill (₹${pendingInfo.total_amount || 0})`
                        : 'View & Bill'}
                  </button>
                )}

                {/* Status control */}
                {st === 'free' && !pendingInfo && (
                  <button onClick={() => updateStatus(table, 'occupied')}
                    className="w-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-bold text-xs py-2 rounded-xl hover:bg-amber-500/20 transition-colors flex items-center justify-center gap-1.5 cursor-pointer">
                    <Users size={12} /> Mark Guests Seated
                  </button>
                )}
                {st === 'occupied' && !pendingInfo && (
                  <button onClick={() => updateStatus(table, 'free')}
                    className="w-full bg-green-500/10 text-green-400 border border-green-500/20 font-bold text-xs py-2 rounded-xl hover:bg-green-500/20 transition-colors flex items-center justify-center gap-1.5 cursor-pointer">
                    <Check size={12} /> Mark Free
                  </button>
                )}

                {/* Transfer / Move Session button when table is seated or active */}
                {(st === 'hold' || st === 'occupied' || hasBillableOrders) && (
                  <button
                    onClick={() => openTransferModal(table)}
                    className="w-full bg-purple-500/10 text-purple-300 border border-purple-500/20 font-bold text-xs py-2 rounded-xl hover:bg-purple-500/20 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowRightLeft size={12} /> Move / Swap Table
                  </button>
                )}

                {/* Unmerge */}
                {(mergedWithTable || isMergedInto) && (
                  <button onClick={() => handleUnmerge(table)}
                    className="w-full bg-blue-500/10 text-blue-400 border border-blue-500/20 font-bold text-xs py-2 rounded-xl hover:bg-blue-500/20 transition-colors flex items-center justify-center gap-1.5 cursor-pointer">
                    <X size={12} /> Unmerge
                  </button>
                )}

                <div className="flex gap-2">
                  {qrMenuEnabled && (
                    <button onClick={() => downloadQR(table)}
                      className="flex-1 bg-white/5 text-gray-400 border border-white/10 font-medium text-xs py-2 rounded-xl hover:bg-white/10 hover:text-gray-200 transition-colors flex items-center justify-center gap-1 cursor-pointer">
                      <Download size={11} /> QR
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditTableModal(table)}
                    disabled={st !== 'free' || Boolean(pendingInfo)}
                    title={st === 'free' && !pendingInfo ? 'Edit table name, seats or group' : 'Edit allowed only when table is Free'}
                    className="px-3 py-2 bg-amber-500/10 border border-amber-500/20 text-amber-400 hover:bg-amber-500/20 rounded-xl transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center"
                  >
                    <Pencil size={12} />
                  </button>
                  <button onClick={() => handleDeleteTable(table)}
                    className="px-3 py-2 bg-red-500/5 border border-red-500/10 text-red-400/60 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-colors cursor-pointer">
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            </motion.div>
          );
        })}

        {filteredTables.length === 0 && (
          <div className="col-span-full py-20 text-center text-gray-600">
            <Grid3x3 size={40} className="mx-auto mb-4 opacity-30" />
            <p className="text-sm">No tables match your filters.</p>
          </div>
        )}
      </div>

      {/* Add Table Modal */}
      <AnimatePresence>
        {showAddTableModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={() => setShowAddTableModal(false)}>
            <motion.div initial={{ scale: 0.95, y: 15 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 15 }}
              className="bg-[#0f0f0f] border border-amber-500/20 rounded-2xl p-6 w-full max-w-sm shadow-2xl"
              onClick={e => e.stopPropagation()}>
              <h2 className="text-lg font-black text-white mb-5">Add New Table</h2>
              <form onSubmit={createTable} className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">Table Name / Number *</label>
                  <input type="text" value={newTableNumber} onChange={e => setNewTableNumber(e.target.value)} placeholder="e.g. Table 11"
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">Seating Capacity</label>
                  <div className="grid grid-cols-4 gap-2">
                    {CAPACITIES.map(c => (
                      <button key={c} type="button" onClick={() => setNewTableCapacity(c)}
                        className={`py-2 rounded-xl text-sm font-bold border transition-all cursor-pointer ${newTableCapacity === c ? 'bg-amber-500 text-black border-amber-500' : 'bg-[#1a1a1a] text-gray-400 border-white/10 hover:border-white/20'}`}>
                        {c} 👥
                      </button>
                    ))}
                  </div>
                </div>
                {groups.length > 0 && (
                  <div>
                    <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">Group (Optional)</label>
                    <select value={newTableGroupId} onChange={e => setNewTableGroupId(e.target.value)}
                      className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50">
                      <option value="">No Group</option>
                      {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                  </div>
                )}
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                    Custom Menu URL (After /menu/)
                  </label>
                  <div className="flex items-center bg-[#1a1a1a] border border-white/10 rounded-xl px-3 py-2 text-xs focus-within:border-amber-500/50">
                    <span className="text-gray-500 font-mono text-[11px] select-none shrink-0">{window.location.origin}/menu/</span>
                    <input
                      type="text"
                      value={newTableSlug}
                      onChange={e => setNewTableSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, '-'))}
                      placeholder={
                        (() => {
                          const gName = groups.find(g => String(g.id) === String(newTableGroupId))?.name || '';
                          const tNum = newTableNumber || 'table-01';
                          return `${gName ? gName.toLowerCase().replace(/\s+/g, '-') + '-' : ''}${tNum.toLowerCase().replace(/\s+/g, '-')}`;
                        })()
                      }
                      className="bg-transparent text-amber-400 font-mono text-xs outline-none flex-1 ml-0.5 placeholder:text-gray-600"
                    />
                  </div>
                  <p className="text-[10px] text-gray-500 mt-1">Default is Table Group followed by Table Number.</p>
                </div>
                {addTableError && (
                  <div className="flex items-center gap-2 text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-3">
                    <AlertCircle size={13} /> {addTableError}
                  </div>
                )}
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => setShowAddTableModal(false)}
                    className="flex-1 py-2.5 border border-white/10 text-gray-400 rounded-xl text-sm font-bold hover:bg-white/5 cursor-pointer transition-colors">
                    Cancel
                  </button>
                  <button type="submit"
                    className="flex-1 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black rounded-xl text-sm font-black cursor-pointer">
                    Add Table
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Merge Tables Modal */}
      <AnimatePresence>
        {showMergeModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={() => setShowMergeModal(false)}>
            <motion.div initial={{ scale: 0.95, y: 15 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 15 }}
              className="bg-[#0f0f0f] border border-blue-500/20 rounded-2xl p-6 w-full max-w-sm shadow-2xl"
              onClick={e => e.stopPropagation()}>
              <h2 className="text-lg font-black text-white mb-2">Merge Tables</h2>
              <p className="text-xs text-gray-500 mb-5">Only tables from the same group without active orders can be merged.</p>
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">Primary Table (merge INTO)</label>
                  <select
                    value={mergeTable1}
                    onChange={e => {
                      const nextId = e.target.value;
                      setMergeTable1(nextId);
                      setMergeError('');
                      const p1 = tables.find(t => String(t.id) === String(nextId));
                      const p2 = tables.find(t => String(t.id) === String(mergeTable2));
                      if (p1 && p2 && (p1.group_id || null) !== (p2.group_id || null)) {
                        setMergeTable2('');
                      }
                    }}
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-gray-200 outline-none focus:border-blue-500/50">
                    <option value="">Select table...</option>
                    {tables.filter(t => mergableStatuses.includes(t.status || 'free') && !t.merged_with_id).map(t => {
                      const children = tables.filter(c => c.merged_with_id === t.id);
                      const groupPrefix = t.group_name ? `[${t.group_name}] ` : '[No Group] ';
                      const suffix = children.length > 0 ? ` — Primary for ${children.map(c => c.table_number).join(', ')}` : '';
                      return (
                        <option key={t.id} value={t.id}>{groupPrefix}{t.table_number} ({t.status || 'free'}){suffix}</option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">Table to Merge</label>
                  <select value={mergeTable2} onChange={e => setMergeTable2(e.target.value)}
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-gray-200 outline-none focus:border-blue-500/50">
                    <option value="">Select table...</option>
                    {(() => {
                      const selectedPrimary = tables.find(t => String(t.id) === String(mergeTable1));
                      return tables
                        .filter(t => {
                          if (!mergableStatuses.includes(t.status || 'free') || t.merged_with_id) return false;
                          if (String(t.id) === String(mergeTable1)) return false;
                          if (selectedPrimary && (t.group_id || null) !== (selectedPrimary.group_id || null)) return false;
                          return true;
                        })
                        .map(t => {
                          const groupPrefix = t.group_name ? `[${t.group_name}] ` : '[No Group] ';
                          return (
                            <option key={t.id} value={t.id}>{groupPrefix}{t.table_number} ({t.status || 'free'})</option>
                          );
                        });
                    })()}
                  </select>
                </div>
                {mergeError && (
                  <div className="flex items-center gap-2 text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-3">
                    <AlertCircle size={13} /> {mergeError}
                  </div>
                )}
                <div className="flex gap-3 pt-2">
                  <button onClick={() => { setShowMergeModal(false); setMergeError(''); }}
                    className="flex-1 py-2.5 border border-white/10 text-gray-400 rounded-xl text-sm font-bold hover:bg-white/5 cursor-pointer">
                    Cancel
                  </button>
                  <button onClick={handleMerge}
                    className="flex-1 py-2.5 bg-gradient-to-r from-blue-600 to-blue-500 text-white rounded-xl text-sm font-black cursor-pointer flex items-center justify-center gap-2">
                    <GitMerge size={14} /> Merge
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bill Request Toast Notifications */}
      <div className="fixed top-4 right-4 z-[9999] space-y-2 max-w-sm w-full pointer-events-none">
        <AnimatePresence>
          {notifications.map(note => (
            <motion.div
              key={note.id}
              initial={{ opacity: 0, x: 100, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 100, scale: 0.9 }}
              transition={{ duration: 0.3 }}
              className="bg-[#0f0f0f] border border-amber-500/30 shadow-[0_0_20px_rgba(251,191,36,0.1)] rounded-2xl p-4 pointer-events-auto flex items-start gap-3"
            >
              <div className="bg-amber-500/10 border border-amber-500/20 p-2 rounded-xl shrink-0">
                <Bell size={18} className="text-amber-500" />
              </div>
              <div className="flex-1">
                <p className="font-bold text-sm text-gray-200 uppercase tracking-wider">Bill Request</p>
                <p className="text-gray-400 text-sm mt-0.5">{note.message}</p>
              </div>
              <button
                onClick={() => setNotifications(prev => prev.filter(n => n.id !== note.id))}
                className="text-gray-600 hover:text-gray-300 p-1 transition-colors cursor-pointer"
              >
                <X size={14} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AppDialog dialogState={dialogState} closeDialog={closeDialog} />
      <PlaceOrderModal
        isOpen={isPlaceOrderOpen}
        onClose={() => { setIsPlaceOrderOpen(false); setSelectedTableForOrder(null); }}
        onOrderPlaced={() => {
          fetchTables();
          fetchPendingBilling();
        }}
        defaultOrderType={selectedTableForOrder ? 'dine_in' : 'takeaway'}
        preselectedTableId={selectedTableForOrder?.id}
      />
      <TableBillingModal
        isOpen={isBillingModalOpen}
        onClose={closeBillingModal}
        selectedTarget={selectedBillingTarget}
        billing={billingDetail}
        loading={billingLoading}
        activeReports={activeReports}
        paymentMethod={paymentMethod}
        setPaymentMethod={setPaymentMethod}
        printBill={printBill}
        setPrintBill={setPrintBill}
        onGenerateBill={handleGenerateBill}
        onToggleComplimentary={handleToggleComplimentary}
        settledReceipt={settledReceipt}
      />

      {/* Edit Table Modal (Admin, Free tables only) */}
      <AnimatePresence>
        {showEditTableModal && editingTable && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={() => setShowEditTableModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, y: 15 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 15 }}
              className="bg-[#0f0f0f] border border-amber-500/20 rounded-2xl p-6 w-full max-w-sm shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Pencil size={17} className="text-amber-400" />
                  <h2 className="text-lg font-black text-white">Edit Table</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEditTableModal(false)}
                  className="text-gray-500 hover:text-white cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleUpdateTable} className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                    Table Name / Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={editTableForm.table_number}
                    onChange={e => setEditTableForm(f => ({ ...f, table_number: e.target.value }))}
                    placeholder="e.g. Table 11"
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                    Seating Capacity
                  </label>
                  <div className="grid grid-cols-4 gap-2 mb-2">
                    {CAPACITIES.map(c => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setEditTableForm(f => ({ ...f, capacity: c }))}
                        className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          Number(editTableForm.capacity) === c
                            ? 'bg-amber-500 text-black border-amber-500'
                            : 'bg-[#1a1a1a] text-gray-400 border-white/10 hover:border-white/20'
                        }`}
                      >
                        {c} 👥
                      </button>
                    ))}
                  </div>
                  <input
                    type="number"
                    min="1"
                    value={editTableForm.capacity}
                    onChange={e => setEditTableForm(f => ({ ...f, capacity: e.target.value }))}
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-2 text-xs text-gray-200 font-mono outline-none focus:border-amber-500/50"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                    Table Group
                  </label>
                  <select
                    value={editTableForm.group_id}
                    onChange={e => setEditTableForm(f => ({ ...f, group_id: e.target.value }))}
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  >
                    <option value="">No Group</option>
                    {groups.map(g => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                    Menu URL Slug (Optional Override)
                  </label>
                  <input
                    type="text"
                    value={editTableForm.custom_slug}
                    onChange={e => setEditTableForm(f => ({ ...f, custom_slug: e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, '-') }))}
                    placeholder={(() => {
                      const gName = groups.find(g => String(g.id) === String(editTableForm.group_id))?.name || '';
                      const tNum = editTableForm.table_number || 'table';
                      return `${gName ? gName.toLowerCase().replace(/\s+/g, '-') + '-' : ''}${tNum.toLowerCase().replace(/\s+/g, '-')}`;
                    })()}
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-2 text-xs font-mono text-amber-400 outline-none focus:border-amber-500/50 placeholder:text-gray-600"
                  />
                  <p className="text-[10px] text-gray-500 mt-1">Leave blank to auto-generate QR link from Group + Table Name.</p>
                </div>

                {editTableError && (
                  <div className="flex items-center gap-2 text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-3">
                    <AlertCircle size={13} className="shrink-0" /> {editTableError}
                  </div>
                )}

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowEditTableModal(false)}
                    className="flex-1 py-2.5 border border-white/10 text-gray-400 rounded-xl text-sm font-bold hover:bg-white/5 cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={editSaving}
                    className="flex-1 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black rounded-xl text-sm cursor-pointer disabled:opacity-60"
                  >
                    {editSaving ? 'Saving...' : 'Save Table'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Transfer Table Session Modal */}
      <AnimatePresence>
        {showTransferModal && transferSourceTable && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={() => setShowTransferModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, y: 15 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 15 }}
              className="bg-[#0f0f0f] border border-purple-500/30 rounded-2xl p-6 w-full max-w-sm shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center gap-2 mb-2">
                <ArrowRightLeft size={18} className="text-purple-400" />
                <h2 className="text-lg font-black text-white">Move Session to Another Table</h2>
              </div>
              <p className="text-xs text-gray-500 mb-4">
                Transfer all active orders, KOTs, and session status from <strong className="text-amber-400">{transferSourceTable.table_number}</strong> to a free or seated table.
              </p>

              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                    Target Table
                  </label>
                  <select
                    value={transferTargetId}
                    onChange={e => { setTransferTargetId(e.target.value); setTransferError(''); }}
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-gray-200 outline-none focus:border-purple-500/50"
                  >
                    <option value="">Select destination table...</option>
                    {tables
                      .filter(t => t.id !== transferSourceTable.id && !t.merged_with_id && t.status !== 'hold')
                      .map(t => (
                        <option key={t.id} value={t.id}>
                          {t.group_name ? `[${t.group_name}] ` : ''}{t.table_number} ({t.status || 'free'})
                        </option>
                      ))}
                  </select>
                </div>

                {transferError && (
                  <div className="flex items-center gap-2 text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-3">
                    <AlertCircle size={13} /> {transferError}
                  </div>
                )}

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowTransferModal(false)}
                    className="flex-1 py-2.5 border border-white/10 text-gray-400 rounded-xl text-sm font-bold hover:bg-white/5 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleTransferTable}
                    className="flex-1 py-2.5 bg-gradient-to-r from-purple-600 to-purple-500 text-white rounded-xl text-sm font-black cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <ArrowRightLeft size={14} /> Move Session
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default TablesPage;
