import { useCallback, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import {
  clearStoredToken,
  getCurrentUser,
  getStoredToken,
  login as loginRequest,
  logout as logoutRequest,
  setStoredToken,
  type LoginResult,
  type PublicUser,
} from "../api/auth.api";
import { setUnauthorizedHandler } from "../api/client";
import { queryClient } from "../lib/query-client";
import { AuthContext, type AuthContextValue } from "./auth-context";

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [isLoading, setIsLoading] = useState(true);

  const logout = useCallback(() => {
    // DIN-595: vaciar la caché de React Query al cerrar sesión (también por 401) para no mostrar
    // datos de este usuario a la próxima sesión. Se cancela lo que esté en vuelo y se vacía de nuevo
    // al terminar, por si algo se volvió a pedir mientras se esperaba la revocación remota.
    void queryClient.cancelQueries();
    queryClient.clear();
    void (async () => {
      const result = await logoutRequest();
      // Always clear local session — never keep JWT for retry after logout.
      clearStoredToken();
      setToken(null);
      setUser(null);
      queryClient.clear();
      if (!result.serverRevoked) {
        // Local logout succeeded; remote revocation was not confirmed.
        console.info("[auth] Sesión local cerrada; revocación remota no confirmada.", {
          reason: "reason" in result ? result.reason : "unknown",
        });
      }
    })();
  }, []);

  const establishSession = useCallback((sessionToken: string, sessionUser: PublicUser) => {
    // DIN-595: una sesión nueva nunca arranca con caché de otra sesión.
    queryClient.clear();
    setStoredToken(sessionToken);
    setToken(sessionToken);
    setUser(sessionUser);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout();
    });
  }, [logout]);

  useEffect(() => {
    const restoreSession = async () => {
      const storedToken = getStoredToken();
      if (!storedToken) {
        setIsLoading(false);
        return;
      }

      setToken(storedToken);

      try {
        const currentUser = await getCurrentUser();
        setUser(currentUser);
      } catch {
        logout();
      } finally {
        setIsLoading(false);
      }
    };

    void restoreSession();
  }, [logout]);

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResult> => {
      const result = await loginRequest(email, password);
      if (result.requiresTwoFactor === false) {
        establishSession(result.token, result.user);
      }
      return result;
    },
    [establishSession],
  );

  const completeTwoFactorLogin = useCallback(
    (sessionToken: string, sessionUser: PublicUser) => {
      establishSession(sessionToken, sessionUser);
    },
    [establishSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isLoading,
      isAuthenticated: Boolean(token && user),
      login,
      completeTwoFactorLogin,
      logout,
    }),
    [user, token, isLoading, login, completeTwoFactorLogin, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
