/**
 * Whether a header link is the current section: the same path, or a page
 * under the link's first segment (`/eventos` for `/eventos/<slug>/agenda/`).
 * A trailing slash on the current path is ignored.
 */
export function isActiveNav(pathname: string, path: string): boolean {
  const currentPath =
    pathname.endsWith("/") && pathname !== "/"
      ? pathname.slice(0, -1)
      : pathname;
  const currentPathArray = currentPath.split("/").filter(p => p.trim());
  const pathArray = path.split("/").filter(p => p.trim());

  return currentPath === path || currentPathArray[0] === pathArray[0];
}
