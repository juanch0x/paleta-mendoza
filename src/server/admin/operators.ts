import { stripInvisible } from "../../domain/slug";
import { setPasswordLink } from "../auth/set-password-link";
import type { OperatorAccount, OperatorAccounts } from "./operator-accounts";

// Request handling for the operators admin pages (src/pages/admin/operadores/,
// issue 19). Each handler takes the request and returns what the page must
// do: render a view, redirect after a change (POST, redirect, GET), or answer
// 404. Only POST ever writes. A set-password link is shown once, in the
// answer to the POST that issued it, and never put in a URL.

export const OPERATORS_PATH = "/admin/operadores";
export const NEW_OPERATOR_PATH = `${OPERATORS_PATH}/nuevo`;
export const newLinkPath = (id: string) =>
  `${OPERATORS_PATH}/${encodeURIComponent(id)}/enlace-nuevo`;

export const OPERATOR_NAME_MAX_LENGTH = 100;
export const OPERATOR_EMAIL_MAX_LENGTH = 254;

export const OPERATOR_MESSAGES = {
  nameRequired: "Escribí el nombre.",
  nameTooLong: `El nombre puede tener hasta ${OPERATOR_NAME_MAX_LENGTH} caracteres.`,
  emailInvalid: "Escribí un correo válido, por ejemplo nombre@ejemplo.com.",
  emailTaken: "Ya existe una cuenta con ese correo.",
} as const;

export const OPERATOR_FAILURES = {
  load: "No pudimos cargar los operadores. Revisá tu conexión y volvé a intentar.",
  save: "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar el botón para guardar.",
  link: "Se creó la cuenta, pero no pudimos generar el enlace. Buscala en la lista de operadores y tocá «Generar enlace nuevo».",
  action: "No pudimos hacer el cambio. Revisá tu conexión y volvé a intentar.",
} as const;

/** What the admin sends the operator, next to the link. */
export const LINK_INSTRUCTIONS =
  "Mandale este enlace por WhatsApp. Sirve una sola vez y vence en 3 días.";

export type PageResult<View> =
  | { kind: "render"; status: number; view: View }
  | { kind: "redirect"; location: string }
  | { kind: "not-found" };

type Logger = (message: string) => void;

// eslint-disable-next-line no-console -- server log, read in Workers Logs
const defaultLog: Logger = message => console.error(message);

/** Logs a failure without its message, which may hold data or internals. */
function logFailure(log: Logger, action: string, error: unknown) {
  log(
    `Operators admin: ${action} failed (${error instanceof Error ? error.name : "unknown error"}).`
  );
}

const isPost = (request: Request) => request.method.toUpperCase() === "POST";

async function readForm(request: Request): Promise<FormData | undefined> {
  try {
    return await request.formData();
  } catch {
    return undefined;
  }
}

const text = (form: FormData | undefined, name: string): string => {
  const value = form?.get(name);
  return typeof value === "string" ? value : "";
};

/** A link to show once: who it is for and the URL. */
export type IssuedLink = { name: string; url: string };

type Deps = { accounts: OperatorAccounts; log?: Logger };

// ---------------------------------------------------------------- list

/** What the list's buttons post (`accion`), with the operator's `id`. */
export const LIST_ACTIONS = {
  deactivate: "desactivar",
  reactivate: "reactivar",
} as const;

const DONE_PARAMS = {
  deactivated: "desactivado",
  reactivated: "reactivado",
} as const;

export type OperatorListView =
  | {
      operators: OperatorAccount[];
      deactivatedId?: string;
      reactivatedId?: string;
      failure?: "action";
    }
  | { failure: "load" };

/**
 * The list of operators, with a confirmation after a change. On POST,
 * deactivates or reactivates one operator, then redirects back. Nothing
 * else can be posted: there is no delete.
 */
export async function operatorListPage(
  options: Deps & { request: Request }
): Promise<PageResult<OperatorListView>> {
  const { request, accounts, log = defaultLog } = options;
  const url = new URL(request.url);

  const render = async (
    status: number,
    extra: { failure?: "action" } = {}
  ): Promise<PageResult<OperatorListView>> => {
    let operators: OperatorAccount[];
    try {
      operators = await accounts.list();
    } catch (error) {
      logFailure(log, "list", error);
      return { kind: "render", status: 503, view: { failure: "load" } };
    }
    // The confirmation names an operator only if they exist, so a crafted
    // link cannot make the page claim something was done.
    const known = (id: string | null) =>
      id && operators.some(operator => operator.id === id) ? id : undefined;
    return {
      kind: "render",
      status,
      view: {
        operators,
        deactivatedId: known(url.searchParams.get(DONE_PARAMS.deactivated)),
        reactivatedId: known(url.searchParams.get(DONE_PARAMS.reactivated)),
        ...extra,
      },
    };
  };

  if (!isPost(request)) return render(200);

  const form = await readForm(request);
  const action = text(form, "accion");
  const id = text(form, "id");
  const change =
    action === LIST_ACTIONS.deactivate
      ? { run: accounts.deactivate, done: DONE_PARAMS.deactivated }
      : action === LIST_ACTIONS.reactivate
        ? { run: accounts.reactivate, done: DONE_PARAMS.reactivated }
        : undefined;
  if (!change || !id) return render(400);

  let changed: boolean;
  try {
    changed = await change.run(id);
  } catch (error) {
    logFailure(log, action, error);
    return render(503, { failure: "action" });
  }
  if (!changed) return { kind: "not-found" };
  return {
    kind: "redirect",
    location: `${OPERATORS_PATH}?${new URLSearchParams({ [change.done]: id })}`,
  };
}

// ---------------------------------------------------------------- create

export type OperatorField = "name" | "email";
export type OperatorFieldError = { field: OperatorField; message: string };

export type NewOperatorView =
  | {
      state: "form";
      values: { name: string; email: string };
      errors: OperatorFieldError[];
      failure?: "save";
    }
  | { state: "created"; link: IssuedLink }
  | { state: "created-without-link"; name: string };

/** Strips invisible characters, trims and collapses repeated spaces. */
function normalizeName(raw: string): string {
  return stripInvisible(raw).trim().replace(/\s+/g, " ");
}

/**
 * The new-operator form ("Nombre" and "Correo"); on POST, creates the
 * operator and shows their set-password link once, on `origin`.
 */
export async function newOperatorPage(
  options: Deps & { request: Request; origin: string }
): Promise<PageResult<NewOperatorView>> {
  const { request, origin, accounts, log = defaultLog } = options;
  if (!isPost(request)) {
    return {
      kind: "render",
      status: 200,
      view: { state: "form", values: { name: "", email: "" }, errors: [] },
    };
  }

  const form = await readForm(request);
  const values = { name: text(form, "name"), email: text(form, "email") };
  const formView = (
    status: number,
    errors: OperatorFieldError[],
    failure?: "save"
  ): PageResult<NewOperatorView> => ({
    kind: "render",
    status,
    view: { state: "form", values, errors, failure },
  });

  const name = normalizeName(values.name);
  const email = values.email.trim();
  const errors: OperatorFieldError[] = [];
  if (!name) {
    errors.push({ field: "name", message: OPERATOR_MESSAGES.nameRequired });
  } else if (name.length > OPERATOR_NAME_MAX_LENGTH) {
    errors.push({ field: "name", message: OPERATOR_MESSAGES.nameTooLong });
  }
  if (
    !email ||
    email.length > OPERATOR_EMAIL_MAX_LENGTH ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    errors.push({ field: "email", message: OPERATOR_MESSAGES.emailInvalid });
  }
  if (errors.length > 0) return formView(422, errors);

  let result: Awaited<ReturnType<OperatorAccounts["create"]>>;
  try {
    result = await accounts.create({ name, email });
  } catch (error) {
    logFailure(log, "create", error);
    return formView(503, [], "save");
  }
  if (result.status === "duplicate") {
    return formView(422, [
      { field: "email", message: OPERATOR_MESSAGES.emailTaken },
    ]);
  }
  if (result.status === "invalid-email") {
    return formView(422, [
      { field: "email", message: OPERATOR_MESSAGES.emailInvalid },
    ]);
  }
  if (!result.token) {
    log("Operators admin: create succeeded but issuing the link failed.");
    return {
      kind: "render",
      status: 201,
      view: { state: "created-without-link", name: result.operator.name },
    };
  }
  return {
    kind: "render",
    status: 201,
    view: {
      state: "created",
      link: {
        name: result.operator.name,
        url: setPasswordLink(origin, result.token),
      },
    },
  };
}

// ---------------------------------------------------------------- new link

export type NewLinkView =
  | { state: "load-failure" }
  | { state: "confirm"; operator: OperatorAccount; failure?: "action" }
  | { state: "inactive"; operator: OperatorAccount }
  | { state: "issued"; link: IssuedLink };

/**
 * "Generar enlace nuevo" for the operator `id`. GET asks for confirmation
 * (it signs the operator out and their password stops working); POST
 * replaces the password, ends their sessions, invalidates earlier links and
 * shows the new link once, on `origin`.
 */
export async function newLinkPage(
  options: Deps & { request: Request; id: string; origin: string }
): Promise<PageResult<NewLinkView>> {
  const { request, id, origin, accounts, log = defaultLog } = options;

  let operator: OperatorAccount | undefined;
  try {
    operator = await accounts.get(id);
  } catch (error) {
    logFailure(log, "new link (loading)", error);
    return { kind: "render", status: 503, view: { state: "load-failure" } };
  }
  if (!operator) return { kind: "not-found" };
  if (!operator.active) {
    return {
      kind: "render",
      status: isPost(request) ? 409 : 200,
      view: { state: "inactive", operator },
    };
  }
  if (!isPost(request)) {
    return {
      kind: "render",
      status: 200,
      view: { state: "confirm", operator },
    };
  }

  let issued: Awaited<ReturnType<OperatorAccounts["regenerateLink"]>>;
  try {
    issued = await accounts.regenerateLink(id);
  } catch (error) {
    logFailure(log, "new link", error);
    return {
      kind: "render",
      status: 503,
      view: { state: "confirm", operator, failure: "action" },
    };
  }
  if (!issued) return { kind: "not-found" };
  return {
    kind: "render",
    status: 200,
    view: {
      state: "issued",
      link: {
        name: issued.operator.name,
        url: setPasswordLink(origin, issued.token),
      },
    },
  };
}
