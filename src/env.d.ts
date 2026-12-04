declare namespace App {
  interface Locals {
    /** Set by src/middleware.ts on admin routes, once the email is verified as an admin. */
    admin?: { email: string };
  }
}
