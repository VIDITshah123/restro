let swRegPromise = null;

export const getNotificationPermission = () => {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
};

export const ensureKdsServiceWorker = async () => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (!swRegPromise) {
    swRegPromise = navigator.serviceWorker
      .register('/sw-kds.js')
      .catch(() => null);
  }
  return swRegPromise;
};

export const requestKdsNotificationPermission = async () => {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    await ensureKdsServiceWorker();
    if (Notification.permission === 'granted') {
      return 'granted';
    }
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return getNotificationPermission();
  }
};

export const showKotPushNotification = async ({
  kotNumber = 'KOT',
  stationName = 'Kitchen',
  tableLabel = '',
  itemsSummary = '',
  url = '/kds/pin'
}) => {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const title = `New ${kotNumber} · ${stationName}`;
  const body = [tableLabel ? `Order: ${tableLabel}` : '', itemsSummary]
    .filter(Boolean)
    .join('\n') || 'New order ticket received in kitchen.';
  const tag = `kds-${kotNumber}-${stationName}`;

  const options = {
    body,
    tag,
    renotify: true,
    requireInteraction: true,
    data: { url }
  };

  try {
    const reg = await ensureKdsServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(title, options);
      return true;
    }
  } catch {
    // Fall back to standard Notification API below
  }

  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
};
