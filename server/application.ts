import { randomBytes } from 'node:crypto';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { openDatabase, ticketStore } from './database';

const localOrigin = 'http://127.0.0.1:5173';
const localUser = {
  id: 'local-development-user',
  name: 'Local developer',
  email: 'developer@localhost',
  local: true,
};
const ephemeralSecret = randomBytes(32).toString('hex');
let application: ReturnType<typeof createApplication> | undefined;

async function createApplication() {
  const localLogin = import.meta.env.DEV && process.env.TICKET_LOCAL_LOGIN === '1';
  const baseURL = new URL(process.env.BETTER_AUTH_URL || localOrigin).origin;
  const googleId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const allowedEmail = process.env.GOOGLE_ALLOWED_EMAIL?.trim().toLowerCase();
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  const googleReady = !localLogin && Boolean(googleId && googleSecret && allowedEmail && secret && secret.length >= 32);
  const database = openDatabase(localLogin);

  const options = {
    appName: 'Ticket Desk',
    database,
    secret: googleReady ? secret : ephemeralSecret,
    baseURL,
    trustedOrigins: [baseURL],
    onAPIError: { errorURL: baseURL },
    socialProviders: googleReady && googleId && googleSecret
      ? { google: { clientId: googleId, clientSecret: googleSecret } }
      : {},
    databaseHooks: {
      user: {
        create: {
          before: async (user) =>
            user.emailVerified && user.email.toLowerCase() === allowedEmail,
        },
      },
    },
  } satisfies BetterAuthOptions;

  try {
    const { runMigrations } = await getMigrations(options);
    await runMigrations();
    if (localLogin) {
      database.prepare(`
        INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
        VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT (id) DO NOTHING
      `).run(localUser.id, localUser.name, localUser.email);
    }
    const tickets = ticketStore(database);
    const auth = betterAuth(options);
    return {
      auth,
      googleReady,
      tickets,
      async viewer(request: Request) {
        const origin = new URL(request.url).origin;
        if (localLogin) {
          return origin === baseURL && new URL(origin).hostname === '127.0.0.1'
            ? localUser
            : null;
        }
        if (!googleReady || origin !== baseURL) return null;

        const session = await auth.api.getSession({ headers: request.headers });
        const user = session?.user;
        if (!user?.emailVerified || user.email.toLowerCase() !== allowedEmail) return null;
        return { id: user.id, name: user.name, email: user.email, local: false };
      },
    };
  } catch (error) {
    database.close();
    throw error;
  }
}

export function getApplication() {
  application ??= createApplication().catch((error: unknown) => {
    application = undefined;
    throw error;
  });
  return application;
}
