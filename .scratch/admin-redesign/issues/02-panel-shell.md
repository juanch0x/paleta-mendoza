# 02: Panel shell with a fixed menu

**What to build:** Every panel screen gets the panel's own header and menu instead of the public ones: a bottom bar on phones, a sidebar on desktop, and a "Más" screen at `/admin/mas`.

**Who:** an agent

**Blocked by:** none

**Status:** ready-for-agent

- [ ] Menu entries come from `can()`, with the current section marked in words for screen readers
- [ ] An operator can open `/admin/mas`; it shows only their account and "Cerrar sesión"
- [ ] The public header, live dot, theme button and footer are gone from the panel; "Ver el sitio" is there
- [ ] `/ingresar` and `/crear-contrasena` keep the public header and show no panel menu
- [ ] "Empezar" and "Terminar" work from the tournament and evento screens' flow, still visible with their reason when disabled
- [ ] The menu never covers content, keyboard focus or a dialog, including a phone on its side and one with a home indicator
- [ ] Targets are at least 48px, there is a skip link, focus is visible, and nothing overflows at 320, 390, 640, 768 and 1440px

**Notes and constraints:**

- `AdminLayout` is also used by the two signed-out pages, so the shell needs its own component or an explicit option.
- A new segment is admin only until it is mapped in `admin-guard.ts` and `permissions.ts`; otherwise operators get a 403.
- `admin-layout-links.test.ts` pins where logout lives and that every screen has a back link. Update it for the new rule.
- `LifecycleBar` owns `:has` rules for scroll padding and short screens. Remove them with the bar and give the menu its own.
- The theme script loads from `Layout.astro` and does not need the button.
- Logout stays a POST form.
