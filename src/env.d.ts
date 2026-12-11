declare namespace App {
  interface Locals {
    /**
     * Set by src/middleware.ts on admin routes: the signed-in user, once their
     * Better Auth session is read and their role is `admin`. Admin-only pages
     * check it as a second net behind the middleware.
     */
    admin?: import("./server/auth/session").SignedInUser;
    /**
     * Set by src/middleware.ts on every admin route it lets through: the
     * signed-in admin or operator, with their panel role. Pages build the
     * menu from it and check permissions with `can`
     * (src/server/access/permissions.ts).
     */
    panel?: {
      user: import("./server/auth/session").SignedInUser;
      role: import("./server/access/permissions").PanelRole;
    };
  }
}
