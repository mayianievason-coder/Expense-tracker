/**
 * Dev identity: until real sign-in ships (Milestone 14), the app signs in as
 * one of these seeded users from the "Act as" page. They are created by
 * `npm run seed:dev`.
 *
 * Enabled only when ALLOW_DEV_IDENTITY=true. Until launch this is also allowed
 * on Vercel Production, but next.config.ts refuses to build Production with it
 * unless the site is verifiably behind Vercel Authentication.
 * REMOVE FROM PRODUCTION AT GO-LIVE (MILESTONES.md, Stage C).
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
  return process.env.ALLOW_DEV_IDENTITY === "true";
}

/** Where signed-out visitors are sent. Becomes /login in Milestone 14. */
export const SIGN_IN_PATH = "/dev-login";
