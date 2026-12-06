import { prisma } from '../lib/prisma.js';
import { Prisma } from '../generated/prisma/client.js';
import { recordAudit } from './audit.js';

export type SessionFailure = 'not_found';

export class SessionError extends Error {
    readonly reason: SessionFailure;

    constructor(reason: SessionFailure) {
        super(reason);

        this.name = 'SessionError';
        this.reason = reason;
    }
}

export interface ActiveSession {
    sid: string;
    userId: string;
    userName: string;
    name: string;
    puntoVuela: string | null;
    userEmail: string;
    expire: Date;
    loginAt: Date | null;
    current: boolean;
}

// sess es el JSON de express-session
// El operador ->> de Postgres saca el campo como texto directamente del JSON
export const listActiveSessions = async (
    currentSid: string,
): Promise<ActiveSession[]> => {
    const rows = await prisma.$queryRaw<
        {
            sid: string;
            userId: string;
            name: string;
            lastName: string;
            puntoVuela: string | null;
            email: string;
            expire: Date;
            loginAt: string | null;
        }[]
    >`
        SELECT
            s.sid,
            s.sess ->> 'userId' AS "userId",
            u.name,
            u."lastName",
            u."puntoVuela",
            u.email,
            s.expire,
            s.sess ->> 'loginAt' AS "loginAt"
        FROM session s
        JOIN users u ON u.id = (s.sess ->> 'userId')::uuid
        WHERE s.expire > now() AND s.sess ->> 'userId' IS NOT NULL
        ORDER BY s.expire DESC
    `;

    return rows.map((row) => ({
        sid: row.sid,
        userId: row.userId,
        userName: `${row.name} ${row.lastName}`.trim(),
        name: row.name,
        puntoVuela: row.puntoVuela,
        userEmail: row.email,
        expire: row.expire,
        loginAt: row.loginAt ? new Date(row.loginAt) : null,
        current: row.sid === currentSid,
    }));
};

export const revokeSession = async (sid: string): Promise<void> => {
    try {
        await prisma.session.delete({ where: { sid } });
    } catch (e) {
        if (
            e instanceof Prisma.PrismaClientKnownRequestError &&
            e.code === 'P2025'
        ) {
            throw new SessionError('not_found');
        }

        throw e;
    }
};

export const revokeAllSessionsExcept = async (
    keepSid: string,
): Promise<void> => {
    await prisma.$executeRaw`
        DELETE FROM session WHERE sid != ${keepSid}
    `;
};

// Reconcilia sesiones que expiraron sin logout explícito (cierre de pestaña,
// apagado, corte de red): si no hay prune automático (ver middleware/session.ts),
// estas filas quedan en `session` tras `expire`. Cada una se convierte en un
// logout_success con la duración real, usando el último heartbeat si lo hubo
// o el propio `expire` como respaldo si nunca llegó uno.
export const reconcileExpiredSessions = async (): Promise<number> => {
    const rows = await prisma.$queryRaw<
        {
            sid: string;
            userId: string | null;
            loginAt: string | null;
            lastSeenAt: string | null;
            expire: Date;
        }[]
    >`
        SELECT
            sid,
            sess ->> 'userId' AS "userId",
            sess ->> 'loginAt' AS "loginAt",
            sess ->> 'lastSeenAt' AS "lastSeenAt",
            expire
        FROM session
        WHERE expire <= now()
    `;

    if (rows.length === 0) return 0;

    for (const row of rows) {
        if (row.userId && row.loginAt) {
            const loginAt = new Date(row.loginAt).getTime();
            const end = row.lastSeenAt
                ? new Date(row.lastSeenAt).getTime()
                : row.expire.getTime();
            const durationSec = Math.max(0, Math.round((end - loginAt) / 1000));

            await recordAudit({
                action: 'logout_success',
                actorId: row.userId,
                newValue: String(durationSec),
            });
        }
    }

    await prisma.$executeRaw`
        DELETE FROM session WHERE  sid IN (${Prisma.join(rows.map((row) => row.sid))})
    `;

    return rows.length;
};

export interface OnlineUser {
    userId: string;
    puntoVuela: string | null;
    name: string;
    lastName: string;
    avatarConfigured: boolean;
}

export const listOnlineUsers = async (): Promise<OnlineUser[]> => {
    const rows = await prisma.$queryRaw<
        {
            userId: string;
            puntoVuela: string | null;
            name: string;
            lastName: string;
            avatarConfigured: boolean;
        }[]
    >`
        SELECT DISTINCT ON (u.id)
            u.id AS "userId",
            u."puntoVuela",
            u.name,
            u."lastName",
            (u."avatarImage" IS NOT NULL) AS "avatarConfigured"
        FROM session s
        JOIN users u ON u.id = (s.sess ->> 'userId')::uuid
        WHERE s.expire > now() AND s.sess ->> 'userId' IS NOT NULL
            AND u."roleId" != 'admin'
    `;

    return rows;
};
