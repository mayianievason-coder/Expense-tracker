/**
 * Dev identity: until real sign-in ships (Milestone 14), the app signs in as
 * one of these seeded users from the "Act as" page. They are created by
 * `npm run seed:dev`.
 *
 * Enabled only when ALLOW_DEV_IDENTITY=true and never in Vercel Production
 * (next.config.ts also refuses to build production with it set).
 */
export const DEV_USERS = [
  { email: "owner@ledgerly.test", name: "Grace Wanjiru", role: "owner" },
  { email: "admin@ledgerly.test", name: "David Otieno", role: "admin" },
  { email: "approver@ledgerly.test", name: "Amina Hassan", role: "approver" },
  { email: "member@ledgerly.test", name: "Brian Kamau", role: "member" },
  { email: "viewer@ledgerly.test", name: "Ruth Achieng", role: "viewer" },
  { email: "outsider@ledgerly.test", name: "Peter Mwangi", role: "outsider" },
] as const;

export function isDevIdentityEnabled(): boolean {
  return process.env.ALLOW_DEV_IDENTITY === "true" && process.env.VERCEL_ENV !== "production";
}

/** Where signed-out visitors are sent. Becomes /login in Milestone 14. */
export const SIGN_IN_PATH = "/dev-login";
