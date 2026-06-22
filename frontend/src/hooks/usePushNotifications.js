/**
 * usePushNotifications
 * Manages Web Push subscription lifecycle.
 *
 * Returns: { supported, permission, subscribed, loading, enable, disable }
 */

import { useState, useEffect, useCallback } from 'react';
import { notificationsAPI } from '../services/api';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

export default function usePushNotifications() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window;

  const [permission, setPermission]   = useState(supported ? Notification.permission : 'denied');
  const [subscribed, setSubscribed]   = useState(false);
  const [loading,    setLoading]      = useState(false);
  const [publicKey,  setPublicKey]    = useState(null);

  // Load VAPID public key and current subscription state
  useEffect(() => {
    if (!supported) return;

    notificationsAPI.getPushKey()
      .then(r => setPublicKey(r.data.publicKey))
      .catch(() => {});

    navigator.serviceWorker.ready.then(reg => {
      reg.pushManager.getSubscription().then(sub => {
        setSubscribed(!!sub);
      });
    }).catch(() => {});
  }, [supported]);

  const enable = useCallback(async () => {
    if (!supported || !publicKey) return;
    setLoading(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') return;

      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });

      await notificationsAPI.pushSubscribe(sub.toJSON());
      setSubscribed(true);
    } catch (err) {
      console.error('Push subscribe failed:', err);
    } finally {
      setLoading(false);
    }
  }, [supported, publicKey]);

  const disable = useCallback(async () => {
    if (!supported) return;
    setLoading(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await notificationsAPI.pushUnsubscribe(sub.endpoint);
        await sub.unsubscribe();
      }
      setSubscribed(false);
    } catch (err) {
      console.error('Push unsubscribe failed:', err);
    } finally {
      setLoading(false);
    }
  }, [supported]);

  return { supported, permission, subscribed, loading, enable, disable };
}
