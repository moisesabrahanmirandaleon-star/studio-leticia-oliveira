import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';

const AuthContext = createContext(null);

function readSavedUser() {
  try {
    const saved = localStorage.getItem('studio_user');
    return saved ? JSON.parse(saved) : null;
  } catch {
    localStorage.removeItem('studio_user');
    return null;
  }
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('studio_token'));
  const [user, setUser] = useState(() => readSavedUser());
  const [loading, setLoading] = useState(true);
  const [connectionWarning, setConnectionWarning] = useState('');

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    setConnectionWarning('');
    localStorage.removeItem('studio_token');
    localStorage.removeItem('studio_user');
  }, []);

  const verifySession = useCallback(async (activeToken) => {
    if (!activeToken) {
      setConnectionWarning('');
      setLoading(false);
      return true;
    }

    try {
      const res = await api.getMe(activeToken);
      setUser(res.user);
      setConnectionWarning('');
      localStorage.setItem('studio_user', JSON.stringify(res.user));
      return true;
    } catch (err) {
      // Só encerra a sessão se o servidor confirmar que o token é inválido/expirado (401/403).
      // Quedas de rede, 503 ou servidor acordando NÃO devem apagar a sessão da dona.
      if (err?.isAuthError || err?.status === 401 || err?.status === 403) {
        console.warn('Sessão expirada ou inválida:', err.message);
        logout();
        return false;
      }

      console.warn('Servidor temporariamente indisponível ao validar sessão (mantendo login salvo):', err.message);
      setConnectionWarning(
        err.message || 'Reconectando ao servidor. Sua sessão permanece salva.'
      );
      return false;
    } finally {
      setLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    verifySession(token);
  }, [token, verifySession]);

  // Se houver aviso de conexão, tentar revalidar automaticamente quando a rede voltar ou o app for reaberto
  useEffect(() => {
    if (!token || !connectionWarning) return;

    const handleReconnect = () => {
      if (document.visibilityState !== 'hidden' && navigator.onLine !== false) {
        verifySession(token);
      }
    };

    window.addEventListener('online', handleReconnect);
    document.addEventListener('visibilitychange', handleReconnect);

    return () => {
      window.removeEventListener('online', handleReconnect);
      document.removeEventListener('visibilitychange', handleReconnect);
    };
  }, [token, connectionWarning, verifySession]);

  const login = async (email, password, options = {}) => {
    const res = await api.login(email, password, options);
    setToken(res.token);
    setUser(res.user);
    setConnectionWarning('');
    localStorage.setItem('studio_token', res.token);
    localStorage.setItem('studio_user', JSON.stringify(res.user));
    return res;
  };

  const retryVerification = () => verifySession(token);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        isAuthenticated: !!token,
        loading,
        connectionWarning,
        retryVerification,
        login,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de AuthProvider');
  }
  return context;
}
