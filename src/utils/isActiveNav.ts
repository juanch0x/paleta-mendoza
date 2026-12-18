/** A path without its trailing slash, except the home page `/`. */
const withoutTrailingSlash = (path: string) =>
  path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;

const firstSegment = (path: string) => path.split("/").find(p => p.trim());

/**
 * Whether a header link is the current section: the same path, or a page
 * under the link's first segment (`/eventos` for `/eventos/<slug>/agenda/`).
 * Trailing slashes are ignored. The home page `/` is active only on `/`.
 */
export function isActiveNav(pathname: string, path: string): boolean {
  const current = withoutTrailingSlash(pathname);
  const link = withoutTrailingSlash(path);
  if (current === link) return true;
  const section = firstSegment(link);
  return section !== undefined && firstSegment(current) === section;
}
