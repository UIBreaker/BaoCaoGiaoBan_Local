import React, { createContext, useState, useEffect, useRef } from 'react';
import authService from '../services/authService';

export const AuthContext = createContext(null);

function sendPresence(tab, token, leaving = false) {
  return fetch('/api/auth/presence/' + tab, {
    method: leaving ? 'DELETE' : 'PUT',
    headers: { Authorization: 'Bearer ' + token },
    keepalive: leaving
  });
}

export const AuthProvider = ({ children }) => {
  const tabId = useRef(null);
  const [user, setUser] = useState(() => {
    try {
      const cached = localStorage.getItem('user_profile');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(!user && Boolean(localStorage.getItem('token')));

  const initAuth = async () => {
    const token = localStorage.getItem('token');
    if (token) {
      try {
        const response = await authService.getMe();
        // Backend returns { success, data: { id, username, department_code, ... } }
        const userData = response.data || response;
        const fullUser = {
          id: userData.id,
          username: userData.username,
          fullName: userData.full_name || userData.department_name || userData.username,
          full_name: userData.full_name || userData.department_name || userData.username,
          departmentCode: userData.department_code || userData.departmentCode,
          departmentName: userData.department_name || userData.departmentName,
          role: userData.role,
          avatar_url: userData.avatar_url || '',
          phone: userData.phone || '',
          email: userData.email || '',
          certificate: userData.certificate || '',
          position: userData.position || '',
          signature_url: userData.signature_url || '',
          bio: userData.bio || '',
          source: userData.source,
          permissions: userData.permissions || {}
        };
        setUser(fullUser);
        localStorage.setItem('user_profile', JSON.stringify(fullUser));
      } catch (error) {
        localStorage.removeItem('token');
        localStorage.removeItem('user_profile');
        setUser(null);
      }
    } else {
      localStorage.removeItem('user_profile');
      setUser(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    initAuth();
  }, []);

  const signedIn = Boolean(user);
  useEffect(() => {
    if (!signedIn) return;
    tabId.current ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('');
    let leaving = false;
    let active = true;
    const heartbeat = async () => {
      const token = localStorage.getItem('token');
      if (!token || leaving) return;
      try {
        const response = await sendPresence(tabId.current, token);
        if (response.status === 401 && active && localStorage.getItem('token') === token) {
          localStorage.removeItem('token');
          localStorage.removeItem('user_profile');
          setUser(null);
        }
      } catch {
        // An unreachable device becomes offline when its most recent heartbeat expires.
      }
    };
    const pageHide = () => {
      leaving = true;
      const token = localStorage.getItem('token');
      if (token) sendPresence(tabId.current, token, true).catch(() => {});
    };
    const pageShow = () => { leaving = false; heartbeat(); };
    const syncLogout = event => {
      if (event.key === 'token' && !event.newValue) {
        if (event.oldValue) sendPresence(tabId.current, event.oldValue, true).catch(() => {});
        setUser(null);
      }
    };
    heartbeat();
    const timer = window.setInterval(heartbeat, 25000);
    window.addEventListener('pagehide', pageHide);
    window.addEventListener('pageshow', pageShow);
    window.addEventListener('online', heartbeat);
    window.addEventListener('storage', syncLogout);
    document.addEventListener('visibilitychange', heartbeat);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('pageshow', pageShow);
      window.removeEventListener('online', heartbeat);
      window.removeEventListener('storage', syncLogout);
      document.removeEventListener('visibilitychange', heartbeat);
    };
  }, [signedIn]);

  const login = async (username, password) => {
    const response = await authService.login(username, password);
    
    if (response?.mustChangePassword) {
      return {
        mustChangePassword: true,
        username: response.data?.username,
        full_name: response.data?.full_name,
        departmentCode: response.data?.departmentCode
      };
    }

    const result = response.data || response;
    const token = result.token;
    const userData = result.user;

    if (token) {
      localStorage.setItem('token', token);
      const fullUser = {
        id: userData.id,
        username: userData.username,
        fullName: userData.full_name || userData.departmentName || userData.username,
        full_name: userData.full_name || userData.departmentName || userData.username,
        departmentCode: userData.departmentCode,
        departmentName: userData.departmentName,
        role: userData.role,
        avatar_url: userData.avatar_url || '',
        phone: userData.phone || '',
        email: userData.email || '',
        certificate: userData.certificate || '',
        position: userData.position || '',
        signature_url: userData.signature_url || '',
        bio: userData.bio || '',
        source: userData.source,
        permissions: userData.permissions || {}
      };
      setUser(fullUser);
      localStorage.setItem('user_profile', JSON.stringify(fullUser));
    }
    return userData;
  };

  const updateCurrentUser = (updatedFields) => {
    setUser(prev => {
      if (!prev) return prev;
      const merged = { ...prev, ...updatedFields };
      if (updatedFields.full_name) {
        merged.fullName = updatedFields.full_name;
      }
      try {
        localStorage.setItem('user_profile', JSON.stringify(merged));
      } catch {}
      return merged;
    });
  };

  const logout = () => {
    if (user?.username) {
      sessionStorage.setItem('just_logged_out_username', user.username);
    }
    const token = localStorage.getItem('token');
    if (token && tabId.current) sendPresence(tabId.current, token, true).catch(() => {});
    localStorage.removeItem('token');
    localStorage.removeItem('user_profile');
    setUser(null);
  };

  const isAdmin = user?.role === 'admin';

  if (loading) {
    return (
      <div style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #1E40AF 0%, #7C3AED 100%)',
      }}>
        <div style={{ textAlign: 'center', color: 'white' }}>
          <div className="spinner" style={{ fontSize: '2rem', marginBottom: '1rem' }}>⏳</div>
          <p>Đang tải...</p>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, login, logout, updateCurrentUser, refreshProfile: initAuth, loading, isAdmin }}>
      {children}
    </AuthContext.Provider>
  );
};
