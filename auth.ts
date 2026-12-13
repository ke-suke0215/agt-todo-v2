import { defineAuth } from 'void/auth';
import { isAllowedAccount } from './server/identity';

export default defineAuth(({ defaults, env }) => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_ALLOWED_EMAIL, BETTER_AUTH_URL } = env;
  const clientId = typeof GOOGLE_CLIENT_ID === 'string' ? GOOGLE_CLIENT_ID.trim() : undefined;
  const clientSecret = typeof GOOGLE_CLIENT_SECRET === 'string' ? GOOGLE_CLIENT_SECRET.trim() : undefined;
  const allowedEmail = typeof GOOGLE_ALLOWED_EMAIL === 'string' ? GOOGLE_ALLOWED_EMAIL.trim() : undefined;
  const baseURL = typeof BETTER_AUTH_URL === 'string' ? BETTER_AUTH_URL : undefined;
  return {
    ...defaults,
    ...(baseURL ? {
      baseURL,
      trustedOrigins: [new URL(baseURL).origin],
      onAPIError: { errorURL: new URL('/', baseURL).href },
    } : {}),
    emailAndPassword: { enabled: false },
    socialProviders: clientId && clientSecret && allowedEmail
      ? { google: { clientId, clientSecret } }
      : {},
    databaseHooks: {
      user: {
        create: {
          before: async (user) => isAllowedAccount(user, allowedEmail),
        },
      },
    },
  };
});
