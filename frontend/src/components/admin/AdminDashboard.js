import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { adminAPI } from '../../services/api';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import toast from 'react-hot-toast';
import '../../styles/Admin.css';

const COLORS = ['#2563eb', '#16a34a', '#f59e0b', '#ef4444'];

function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [recentUsers, setRecentUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { loadDashboard(); }, []);

  const loadDashboard = async () => {
    try {
      const res = await adminAPI.getDashboard();
      setStats(res.data.stats);
      setRecentUsers(res.data.recentUsers);
    } catch (error) {
      console.error('Failed to load dashboard:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSync = async () => {
    try {
      toast.loading('Syncing leagues...');
      await adminAPI.syncLeagues();
      toast.dismiss();
      toast.success('Leagues synced!');
    } catch (error) {
      toast.dismiss();
      toast.error('Sync failed');
    }
  };

  const handleClearCache = async () => {
    try {
      await adminAPI.clearCache();
      toast.success('Cache cleared!');
    } catch (error) {
      toast.error('Failed to clear cache');
    }
  };

  if (loading) return <div className="loading">Loading dashboard...</div>;

  const pieData = [
    { name: 'Users', value: stats?.users?.total || 0 },
    { name: 'Teams', value: stats?.teams || 0 },
    { name: 'Leagues', value: stats?.leagues || 0 },
    { name: 'Matches', value: stats?.matches?.total || 0 },
  ];

  return (
    <div className="admin-dashboard">
      <h1>Admin Dashboard</h1>

      {/* Stats Cards */}
      <div className="stats-grid">
        <div className="stat-card admin-stat">
          <h3>{stats?.users?.total || 0}</h3>
          <p>Total Users</p>
          <small>{stats?.users?.active || 0} active</small>
        </div>
        <div className="stat-card admin-stat">
          <h3>{stats?.matches?.total || 0}</h3>
          <p>Total Matches</p>
          <small>{stats?.matches?.live || 0} live now</small>
        </div>
        <div className="stat-card admin-stat">
          <h3>{stats?.teams || 0}</h3>
          <p>Teams</p>
        </div>
        <div className="stat-card admin-stat">
          <h3>{stats?.leagues || 0}</h3>
          <p>Leagues</p>
        </div>
      </div>

      {/* Charts */}
      <div className="charts-grid">
        <div className="chart-card">
          <h3>Data Distribution</h3>
          <ResponsiveContainer width="100%" height={300}>
            <PieChart>
              <Pie data={pieData} cx="50%" cy="50%" outerRadius={100} dataKey="value" label={({ name, value }) => `${name}: ${value}`}>
                {pieData.map((_, index) => (
                  <Cell key={index} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Actions */}
      <div className="admin-actions">
        <h3>Quick Actions</h3>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={handleSync}>Sync Leagues</button>
          <button className="btn btn-secondary" onClick={handleClearCache}>Clear Cache</button>
          <Link to="/admin/users" className="btn btn-secondary">Manage Users</Link>
          <Link to="/admin/ai-metrics" className="btn btn-secondary">AI Model Metrics</Link>
        </div>
      </div>

      {/* Recent Users */}
      <div className="recent-users">
        <h3>Recent Users</h3>
        <table className="admin-table">
          <thead>
            <tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th></tr>
          </thead>
          <tbody>
            {recentUsers.map(user => (
              <tr key={user.id}>
                <td>{user.full_name}</td>
                <td>{user.email}</td>
                <td><span className={`role-badge ${user.role}`}>{user.role}</span></td>
                <td>{new Date(user.created_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default AdminDashboard;
