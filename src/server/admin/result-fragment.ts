// The header the matches page's result dialog sends with its POST, so the
// result screen answers with the saved card instead of a redirect. Its own
// module, free of imports, because the browser bundle (result-dialog.ts)
// shares it with the server (match-result.ts).

export const FRAGMENT_HEADER = "x-paleta-fragment";
export const FRAGMENT_VALUE = "resultado";
