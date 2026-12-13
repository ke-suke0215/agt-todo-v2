import { defineEnv, email, string, url } from 'void/env';

export default defineEnv({
  GOOGLE_CLIENT_ID: string().optional(),
  GOOGLE_CLIENT_SECRET: string().optional(),
  GOOGLE_ALLOWED_EMAIL: email().optional(),
  BETTER_AUTH_URL: url().optional(),
  BETTER_AUTH_SECRET: string().optional(),
  OPENAI_API_KEY: string().optional(),
  OPENAI_MODEL: string().default('gpt-6-luna'),
  LANGFUSE_PUBLIC_KEY: string().optional(),
  LANGFUSE_SECRET_KEY: string().optional(),
  LANGFUSE_BASE_URL: url().optional(),
  TICKET_LOCAL_LOGIN: string().optional(),
});
