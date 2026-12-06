import { useEffect } from 'react';
import { api, setUnauthorizedHandler, ApiError, type User } from '@/lib/api';
import { useAuthStore } from '@/features/auth/store';

const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000;

// Arranque de la sesión: se llama una sola vez, en <App />.
export const useAuthBootstrap = () => {
    const setUser = useAuthStore((s) => s.setUser);
    const user = useAuthStore((s) => s.user);
    const setLoading = useAuthStore((s) => s.setLoading);

    // Un 401 con sesión abierta (caducada o usuario desactivado) recarga la
    // página, igual que el logout. Sin sesión no hace nada: si no, el arranque
    // (/auth/me) o un login fallido provocarían recargas en bucle.
    useEffect(() => {
        setUnauthorizedHandler(() => {
            if (useAuthStore.getState().user) {
                window.location.replace('/');
            }
        });

        return () => setUnauthorizedHandler(null);
    }, []);

    // Al arrancar, pregunta al servidor si ya hay una sesión válida.
    useEffect(() => {
        let cancelled = false;

        api.get<{ user: User }>('/auth/me')
            .then((res) => {
                if (!cancelled) setUser(res.user);
            })
            .catch((e: unknown) => {
                if (cancelled) return;

                if (e instanceof ApiError && e.status === 401) setUser(null);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [setUser, setLoading]);

    // Heartbeat: avisa al servidor mientras la pestaña está visible, para que
    // la duración de sesión refleje uso real y no la sesión expirada a ciegas
    // (ver reconcileExpiredSessions en el backend). Depende de `user`: sin él
    // el primer heartbeat llegaría tarde, justo cuando /auth/me aún no resolvió.
    useEffect(() => {
        if (!user) return;

        const sendHeartbeat = () => {
            if (document.visibilityState !== 'visible') return;

            void api.post('/auth/heartbeat').catch(() => {});
        };

        sendHeartbeat();

        const interval = setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);

        document.addEventListener('visibilitychange', sendHeartbeat);

        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', sendHeartbeat);
        };
    }, [user]);
};
