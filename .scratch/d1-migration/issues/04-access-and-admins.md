# 04: Cloudflare Access and admins

**What to build:** Admin routes require a login, and the database decides who is an admin. Cloudflare Access with email one-time codes authenticates; the new `admins` table (`email` PK) authorizes. Add middleware for admin and API write routes that validates the Access JWT (signature, issuer and audience) and rejects requests whose email is not in `admins`. Seed the maintainer as the first admin through a migration or seed script that reads the email from configuration, not from the repo.

Human step: the maintainer creates the Access application in the Cloudflare dashboard, covering the admin paths on both the `workers.dev` host and preview hosts (so Access cannot be bypassed through another hostname), and sets the session length. The target is about one week, so an operator logged in the day before stays logged in through a tournament; verify the maximum Access allows.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] `admins` table with a generated, hand-reviewed migration
- [ ] Middleware validates the Access JWT (signature, issuer, audience) on admin and API write routes
- [ ] A valid login whose email is not in `admins` gets a clear "not authorized" page
- [ ] A request without a valid Access JWT is rejected, also when it reaches the Worker through another hostname
- [ ] The first admin is seeded without committing the email to the repo
- [ ] Access app configured by the maintainer; session length verified and recorded in this issue

## Comments
