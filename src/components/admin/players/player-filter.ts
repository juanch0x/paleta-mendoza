import { filterPlayerList } from "../../../domain/player-search";

// The browser side of the admin players list (src/pages/admin/jugadores/
// index.astro): it hides the rows that do not match the name typed and the
// category and position chosen. The three combine; nothing goes into the
// URL. Each row carries `data-name`, `data-category` (a category id) and
// `data-position`; an empty attribute means nothing is loaded ("Sin
// cargar"). Without JavaScript nothing runs and the full list shows.

const countLabel = (count: number) =>
  count === 1 ? "1 jugador" : `${count} jugadores`;

/**
 * Wires the filters found under `root` to the list, and applies them once
 * (a browser may restore the fields' values on back navigation). Does
 * nothing when the list is not there, such as when there are no players.
 */
export function setUpPlayerFilter(root: ParentNode = document): void {
  const input = root.querySelector("#player-filter");
  const category = root.querySelector("#category-filter");
  const position = root.querySelector("#position-filter");
  const count = root.querySelector("#player-count");
  const empty = root.querySelector("#player-empty");
  if (
    !(input instanceof HTMLInputElement) ||
    !(category instanceof HTMLSelectElement) ||
    !(position instanceof HTMLSelectElement)
  )
    return;
  const items = [
    ...root.querySelectorAll<HTMLElement>("#player-list > li"),
  ].map(element => ({
    element,
    nombreOficial: element.dataset.name ?? "",
    categoryId: element.dataset.category || undefined,
    posicion: element.dataset.position || undefined,
  }));

  const apply = () => {
    const visible = new Set(
      filterPlayerList(items, {
        query: input.value,
        categoryId: category.value,
        posicion: position.value,
      })
    );
    for (const item of items) item.element.hidden = !visible.has(item);
    if (count) count.textContent = countLabel(visible.size);
    empty?.classList.toggle("hidden", visible.size > 0);
  };
  input.addEventListener("input", apply);
  category.addEventListener("change", apply);
  position.addEventListener("change", apply);
  apply();
}
