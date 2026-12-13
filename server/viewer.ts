import { userTable } from '@auth-schema';
import { getUser } from 'void/auth';
import { db } from 'void/db';
import { env } from 'void/env';
import { isAllowedAccount } from './identity';

const localUser = {
  id: 'local-development-user',
  name: 'Local developer',
  email: 'developer@localhost',
  local: true,
};

export function googleReady() {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim() && env.GOOGLE_ALLOWED_EMAIL);
}

export async function getViewer(request: Request) {
  if (import.meta.env.DEV && env.TICKET_LOCAL_LOGIN === '1' && new URL(request.url).hostname === '127.0.0.1') {
    await db.insert(userTable).values({
      id: localUser.id,
      name: localUser.name,
      email: localUser.email,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).onConflictDoNothing({ target: userTable.id });
    return localUser;
  }

  const user = getUser();
  if (!googleReady() || !user || !isAllowedAccount(user, env.GOOGLE_ALLOWED_EMAIL)) return null;
  if (env.BETTER_AUTH_URL && new URL(request.url).origin !== new URL(env.BETTER_AUTH_URL).origin) return null;
  return { id: user.id, name: user.name, email: user.email, local: false };
}
