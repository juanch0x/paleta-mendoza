// Public page URLs end in a slash, as the static build serves them
// (`/jugadores/ana/`). Pages rendered on demand would otherwise answer both
// `/jugadores/ana` and `/jugadores/ana/`: the same content at two URLs.

/** Whether the last path segment names a file, such as `registro.json`. */
const isFilePath = (path: string) => /\.[^/]+$/.test(path);

/** `path` with one trailing slash; file paths are returned unchanged. */
export function withTrailingSlash(path: string): string {
  if (path.endsWith("/") || isFilePath(path)) return path;
  return `${path}/`;
}

/**
 * Where to send a request for an on-demand page whose path lacks the
 * trailing slash (path plus slash, query string kept), or `undefined` when
 * the path already ends in one.
 */
export function trailingSlashRedirect(url: URL): string | undefined {
  const path = withTrailingSlash(url.pathname);
  return path === url.pathname ? undefined : `${path}${url.search}`;
}
