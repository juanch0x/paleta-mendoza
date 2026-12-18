import type {
  EventoAdminRecord,
  EventoAdminRepository,
  EventoCategoryAdmin,
} from "../data/repositories/types";

// An in-memory eventos store for the handler tests (issue 36): it records
// every call, can fail like a lost connection, and keeps the real store's
// guards (name and club while not finished; categories and their scoring
// only in a draft; exact duplicate names refused; a category with pairs or
// matches never removed; the scoring change only for the confirmed count;
// operators assigned and removed only while not finished).

/** A category as the admin reads it: one set to 21, empty. */
export const categoryRecord = (
  id: number,
  overrides: Partial<EventoCategoryAdmin> = {}
): EventoCategoryAdmin => ({
  id,
  name: `Categoría ${id}`,
  sortOrder: id,
  scoring: { bestOf: 1, targets: [21] },
  pairs: 0,
  matches: 0,
  results: 0,
  ...overrides,
});

/** An evento as the admin reads it, a draft without categories. */
export const eventoRecord = (
  slug: string,
  overrides: Partial<EventoAdminRecord> = {}
): EventoAdminRecord => ({
  slug,
  name: `Evento ${slug}`,
  clubId: "gye",
  clubName: "GYE",
  status: "draft",
  operatorIds: [],
  hasResults: false,
  categories: [],
  ...overrides,
});

export function fakeEventos(initial: EventoAdminRecord[] = []) {
  const rows = new Map(
    initial.map(row => [
      row.slug,
      { ...row, categories: row.categories.map(c => ({ ...c })) },
    ])
  );
  const calls: string[] = [];
  const state = { fails: false, nextId: 1000 };
  const guard = (call: string) => {
    calls.push(call);
    if (state.fails) throw new Error("D1_ERROR: network connection lost");
  };
  const draft = (slug: string) => {
    const row = rows.get(slug);
    return row?.status === "draft" ? row : undefined;
  };
  const copy = (row: EventoAdminRecord): EventoAdminRecord => ({
    ...row,
    categories: [...row.categories]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      .map(c => ({ ...c })),
  });

  const repository: EventoAdminRepository = {
    async list() {
      guard("list");
      return [...rows.values()]
        .reverse()
        .map(({ slug, name, clubId, clubName, status }) => ({
          slug,
          name,
          clubId,
          clubName,
          status,
        }));
    },
    async listAssignedTo(userId) {
      guard("listAssignedTo");
      return [...rows.values()]
        .reverse()
        .filter(
          row => row.status !== "finished" && row.operatorIds.includes(userId)
        )
        .map(({ slug, name, clubId, clubName, status }) => ({
          slug,
          name,
          clubId,
          clubName,
          status,
        }));
    },
    async assignOperator({ slug, userId }) {
      guard("assignOperator");
      const row = rows.get(slug);
      if (!row || row.status === "finished") return "not-assigned";
      if (row.operatorIds.includes(userId)) return "not-assigned";
      row.operatorIds = [...row.operatorIds, userId];
      return "assigned";
    },
    async removeOperator({ slug, userId }) {
      guard("removeOperator");
      const row = rows.get(slug);
      if (!row || row.status === "finished") return "not-removed";
      if (!row.operatorIds.includes(userId)) return "not-removed";
      row.operatorIds = row.operatorIds.filter(id => id !== userId);
      return "removed";
    },
    async slugs() {
      guard("slugs");
      return [...rows.keys()];
    },
    async get(slug) {
      guard("get");
      const row = rows.get(slug);
      return row && copy(row);
    },
    async create(evento) {
      guard("create");
      if (rows.has(evento.slug)) return "duplicate";
      rows.set(evento.slug, {
        ...eventoRecord(evento.slug),
        ...evento,
        clubName: evento.clubId.toUpperCase(),
      });
      return "created";
    },
    async updateDetails(evento) {
      guard("updateDetails");
      const row = rows.get(evento.slug);
      if (!row || row.status === "finished") return "not-editable";
      Object.assign(row, { name: evento.name, clubId: evento.clubId });
      return "updated";
    },
    async addCategory(category) {
      guard("addCategory");
      const row = draft(category.slug);
      if (!row) return "not-editable";
      if (row.categories.some(c => c.name === category.name)) {
        return "duplicate";
      }
      const last = Math.max(0, ...row.categories.map(c => c.sortOrder));
      row.categories.push(
        categoryRecord(state.nextId++, {
          name: category.name,
          scoring: category.scoring,
          sortOrder: last + 1,
        })
      );
      return "added";
    },
    async renameCategory(category) {
      guard("renameCategory");
      const row = draft(category.slug);
      const found = row?.categories.find(c => c.id === category.categoryId);
      if (!row || !found) return "not-editable";
      if (row.categories.some(c => c.name === category.name)) {
        return "duplicate";
      }
      found.name = category.name;
      return "renamed";
    },
    async reorderCategories({ slug, expected, order }) {
      guard("reorderCategories");
      const row = draft(slug);
      if (!row || row.categories.length !== expected.length) {
        return "not-editable";
      }
      const same = expected.every(e =>
        row.categories.some(c => c.id === e.id && c.sortOrder === e.sortOrder)
      );
      if (!same) return "not-editable";
      order.forEach((id, index) => {
        const found = row.categories.find(c => c.id === id);
        if (found) found.sortOrder = index + 1;
      });
      return "reordered";
    },
    async removeCategory({ slug, categoryId }) {
      guard("removeCategory");
      const row = draft(slug);
      const found = row?.categories.find(c => c.id === categoryId);
      if (!row || !found || found.pairs > 0 || found.matches > 0) {
        return "not-removable";
      }
      row.categories = row.categories.filter(c => c.id !== categoryId);
      return "removed";
    },
    async updateCategoryScoring(change) {
      guard("updateCategoryScoring");
      const row = draft(change.slug);
      const found = row?.categories.find(c => c.id === change.categoryId);
      if (!row || !found) return "not-editable";
      const deleted =
        found.results === change.expectedResults ? found.results : 0;
      if (found.results !== deleted) return "not-editable";
      found.results = 0;
      found.scoring = change.scoring;
      return { deleted };
    },
  };
  return { repository, calls, state, rows };
}
