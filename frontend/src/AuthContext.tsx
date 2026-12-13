import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api, ApiError, setToken } from "./api";
import type { User } from "./types";

type DemoAccount = { email: string; password: string } | null;

interface AuthContextValue {
  loading: boolean;
  authRequired: boolean;
  user: User | null;
  demo: DemoAccount;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string) => Promise<void>;
  logout: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [demo, setDemo] = useState<DemoAccount>(null);

  const refresh = useCallback(async () => {
    try {
      const config = await api.authConfig();
      setAuthRequired(config.auth_required);
      setDemo(config.demo);
      try {
        const me = await api.me();
        setUser(me.user);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          setToken("");
          setUser(null);
        } else {
          throw error;
        }
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const result = await api.login(email, password);
    setToken(result.token);
    setUser(result.user);
  }, []);

  const register = useCallback(async (email: string, password: string, name: string) => {
    const result = await api.register(email, password, name);
    setToken(result.token);
    setUser(result.user);
  }, []);

  const logout = useCallback(() => {
    setToken("");
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ loading, authRequired, user, demo, login, register, logout, refresh }),
    [loading, authRequired, user, demo, login, register, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}
