import React, { useState, useEffect } from 'react';
import { notificationsAPI } from '../../services/api';
import { subscribeNotifications } from '../../services/socket';
import usePushNotifications from '../../hooks/usePushNotifications';
import toast from 'react-hot-toast';

function PushToggle() {
  const { supported, permission, subscribed, loading, enable, disable } = usePushNotifications();

  if (!supported) return null;

  const handleToggle = async () => {
    if (subscribed) {
      await disable();
      toast.success('Push notifications disabled.');
    } else {
      await enable();
      if (Notification.permission === 'granted') {
        toast.success('Push notifications enabled!');
      } else if (Notification.permission === 'denied') {
        toast.error('Permission denied — enable notifications in browser settings.');
      }
    }
  };

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 12,
      padding: '12px 16px', borderRadius: 10,
      background: subscribed ? 'rgba(16,185,129,0.08)' : 'rgba(99,102,241,0.08)',
      border: `1px solid ${subscribed ? '#10b98130' : '#6366f130'}`,
      marginBottom: 20,
    }}>
      <span style={{ fontSize: 20 }}>{subscribed ? '🔔' : '🔕'}</span>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: 14, color: '#e2e8f0' }}>
          Push Notifications {subscribed ? 'Enabled' : 'Disabled'}
        </div>
        <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
          {subscribed
            ? 'You will receive alerts when matches start, goals are scored, and predictions resolve.'
            : permission === 'denied'
              ? 'Notifications are blocked. Allow them in your browser settings.'
              : 'Enable to get match alerts even when the app is closed.'}
        </div>
      </div>
      {permission !== 'denied' && (
        <button
          onClick={handleToggle}
          disabled={loading}
          style={{
            padding: '7px 16px', borderRadius: 8, border: 'none',
            background: subscribed ? '#ef444420' : '#6366f1',
            color: subscribed ? '#ef4444' : '#fff',
            fontWeight: 700, fontSize: 13, cursor: loading ? 'not-allowed' : 'pointer',
            opacity: loading ? 0.6 : 1,
            flexShrink: 0,
          }}
        >
          {loading ? '...' : subscribed ? 'Disable' : 'Enable'}
        </button>
      )}
    </div>
  );
}

function Notifications() {
  const [notifications, setNotifications] = useState([]);
  const [pagination, setPagination] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadNotifications();
    const unsubscribe = subscribeNotifications((notification) => {
      setNotifications(prev => [notification, ...prev]);
      toast(notification.title, { icon: '🔔' });
    });
    return unsubscribe;
  }, []);

  const loadNotifications = async (page = 1) => {
    try {
      const res = await notificationsAPI.getAll(page);
      setNotifications(res.data.notifications);
      setPagination(res.data.pagination);
    } catch (error) {
      console.error('Failed to load notifications:', error);
    } finally {
      setLoading(false);
    }
  };

  const markAllRead = async () => {
    try {
      await notificationsAPI.markAllRead();
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      toast.success('All marked as read');
    } catch (error) {
      toast.error('Failed to update');
    }
  };

  if (loading) return <div className="loading">Loading notifications...</div>;

  return (
    <div style={{ padding: '20px', maxWidth: '700px', margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h1 style={{ margin: 0 }}>Notifications</h1>
        {pagination.unread > 0 && (
          <button onClick={markAllRead} className="btn btn-secondary">
            Mark All Read ({pagination.unread})
          </button>
        )}
      </div>

      <PushToggle />

      {notifications.length === 0 ? (
        <p style={{ color: '#94a3b8' }}>No notifications yet.</p>
      ) : (
        <div style={{ display: 'grid', gap: '10px' }}>
          {notifications.map((n, i) => (
            <div key={n.id || i} style={{
              padding: '16px',
              background: n.is_read ? 'rgba(255,255,255,0.03)' : 'rgba(37,99,235,0.08)',
              borderRadius: '10px',
              borderLeft: n.is_read ? '3px solid #334155' : '3px solid #3b82f6',
            }}>
              <strong style={{ color: '#f1f5f9' }}>{n.title}</strong>
              <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: 13 }}>{n.message}</p>
              <small style={{ color: '#475569', fontSize: 11 }}>{new Date(n.created_at).toLocaleString()}</small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default Notifications;
