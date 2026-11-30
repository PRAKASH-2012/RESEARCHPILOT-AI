import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import api from "../services/api";
import {
  clearAuth,
  getStoredUser,
  getToken,
  setSession,
  updateStoredUser,
} from "../services/auth";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [token, setToken] = useState(() => getToken());
  const [loading, setLoading] = useState(() => Boolean(getToken()));

  const applySession = useCallback((data) => {
    setSession(data.access_token, data.user);
    setToken(data.access_token);
    setUser(data.user);
  }, []);

  const logout = useCallback(() => {
    clearAuth();
    setToken(null);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getToken()) {
      setLoading(false);
      return null;
    }
    try {
      const { data } = await api.get("/auth/me");
      setUser(data);
      updateStoredUser(data);
      return data;
    } catch {
      logout();
      return null;
    } finally {
      setLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    refreshUser();
    const handler = () => {
      setUser(null);
      setToken(null);
    };
    window.addEventListener("rp:unauthorized", handler);
    return () => window.removeEventListener("rp:unauthorized", handler);
  }, [refreshUser]);

  const login = useCallback(
    async (email, password) => {
      const { data } = await api.post("/auth/login", { email, password });
      applySession(data);
      return data.user;
    },
    [applySession],
  );

  const register = useCallback(
    async (fullName, email, password) => {
      const { data } = await api.post("/auth/register", {
        full_name: fullName,
        email,
        password,
      });
      applySession(data);
      return data.user;
    },
    [applySession],
  );

  const demoLogin = useCallback(async () => {
    const { data } = await api.post("/auth/demo");
    applySession(data);
    return data.user;
  }, [applySession]);

  const updateUser = useCallback((nextUser) => {
    setUser(nextUser);
    updateStoredUser(nextUser);
  }, []);

  const value = useMemo(
    () => ({
      user,
      token,
      loading,
      isAuthenticated: Boolean(token),
      login,
      register,
      demoLogin,
      logout,
      refreshUser,
      updateUser,
    }),
    [user, token, loading, login, register, demoLogin, logout, refreshUser, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
