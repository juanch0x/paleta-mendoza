declare namespace App {
  interface Locals {
    /**
     * Set by src/middleware.ts on admin routes: the signed-in user, once their
     * Better Auth session is read and their role is `admin`.
     */
    admin?: import("./server/auth/session").SignedInUser;
    /**
     * Set by src/middleware.ts on the operator page (/operador): the
     * signed-in club operator.
     */
    operator?: import("./server/auth/session").SignedInUser;
  }
}
