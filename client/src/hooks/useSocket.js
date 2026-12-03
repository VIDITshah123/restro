import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { useAuthStore, useOrderStore } from '../store';

const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

/**
 * Disconnects Socket.IO before browser bfcache freeze (pagehide) and reconnects
 * seamlessly on pageshow(persisted) so Chrome does not emit bfcache WebSocket errors.
 */
export const bindSocketBfcache = (socket, onRestore) => {
  if (!socket || typeof window === 'undefined') return () => {};

  const handlePageHide = () => {
    try {
      socket.disconnect();
    } catch { /* ignore */ }
  };

  const handlePageShow = (e) => {
    if (e.persisted) {
      try {
        socket.connect();
      } catch { /* ignore */ }
      if (onRestore) onRestore();
    }
  };

  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('pageshow', handlePageShow);

  return () => {
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('pageshow', handlePageShow);
  };
};

export const useKOTSocket = (onNewKOT, onStatusUpdate) => {
  const socketRef = useRef(null);
  const onNewRef = useRef(onNewKOT);
  const onStatusRef = useRef(onStatusUpdate);
  const token = useAuthStore(s => s.token);

  useEffect(() => {
    onNewRef.current = onNewKOT;
  }, [onNewKOT]);

  useEffect(() => {
    onStatusRef.current = onStatusUpdate;
  }, [onStatusUpdate]);

  useEffect(() => {
    const socket = io(`${SOCKET_URL}/kitchen`, {
      auth: { token }
    });
    socketRef.current = socket;

    socket.on('kot:new', (kot) => {
      if (onNewRef.current) onNewRef.current(kot);
    });

    socket.on('kot:statusUpdate', (update) => {
      if (onStatusRef.current) onStatusRef.current(update);
    });

    const unbindBfcache = bindSocketBfcache(socket);

    return () => {
      unbindBfcache();
      socket.disconnect();
    };
  }, [token]);

  const updateStatus = (_kotId, _status) => {
    // Status updates flow through REST endpoints
  };

  return { updateStatus };
};

export const useOrderStatusSocket = (orderId) => {
  const socketRef = useRef(null);
  const updateOrderStatus = useOrderStore(s => s.updateOrderStatus);

  useEffect(() => {
    if (!orderId) return;

    const socket = io(`${SOCKET_URL}/customer`);
    socketRef.current = socket;

    const joinRoom = () => socket.emit('join:order', { orderId });
    joinRoom();
    socket.on('connect', joinRoom);

    socket.on('kot:statusUpdate', ({ newStatus }) => {
      updateOrderStatus(newStatus);
    });

    const unbindBfcache = bindSocketBfcache(socket, joinRoom);

    return () => {
      unbindBfcache();
      socket.disconnect();
    };
  }, [orderId, updateOrderStatus]);
};
