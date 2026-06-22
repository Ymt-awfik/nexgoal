import React, { createContext, useContext, useState, useEffect } from 'react';
import { authAPI } from '../services/api';
import { connectSocket, disconnectSocket } from '../services/socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('token');
    const savedUser = localStorage.getItem('user');

    let parsedUser = null;
    try { parsedUser = savedUser ? JSON.parse(savedUser) : null; } catch {
      localStorage.removeItem('user');
      parsedUser = null;
    }

    if (token && parsedUser) {
      setUser(parsedUser);
      connectSocket();
      // Verify token is still valid
      authAPI.getProfile()
        .then(res => {
          const payload = res.data?.data || res.data;
          const userData = payload?.user || payload;
          if (userData?.id) {
            setUser(userData);
            localStorage.setItem('user', JSON.stringify(userData));
          }
        })
        .catch(() => {
          logout();
        })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (email, password) => {
    const res = await authAPI.login({ email, password });
    const payload = res.data?.data || res.data;
    const { token, user: userData } = payload;
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(userData));
    setUser(userData);
    connectSocket();
    return userData;
  };

  const register = async (email, password, full_name, subscription_tier = 'free') => {
    const res = await authAPI.register({ email, password, full_name, subscription_tier });
    const payload = res.data?.data || res.data;
    const { token, user: userData } = payload;
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(userData));
    setUser(userData);
    connectSocket();
    return userData;
  };

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
    disconnectSocket();
  };

  // Merge partial updates into the current user (e.g. after a subscription change)
  const updateUser = (patch) => {
    setUser(prev => {
      const next = { ...(prev || {}), ...patch };
      localStorage.setItem('user', JSON.stringify(next));
      return next;
    });
  };

  const value = {
    user,
    loading,
    login,
    register,
    logout,
    updateUser,
    isAuthenticated: !!user,
    isAdmin: user?.role === 'admin',
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
