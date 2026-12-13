export function isAllowedAccount(
  user: { email: string; emailVerified: boolean } | null,
  allowedEmail: string | undefined,
) {
  return Boolean(user?.emailVerified && allowedEmail && user.email.toLowerCase() === allowedEmail.trim().toLowerCase());
}
