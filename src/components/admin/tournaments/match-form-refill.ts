import type { MatchCatalog } from "../../../server/admin/tournament-matches";

// The match form's inline script, split in two: `refillPlan` decides what
// the zone and side selects offer for what is chosen (pure, tested), and
// `refillMatchForm` applies it to the page. The server builds the same
// selects with the same rules (`formParts` in tournament-matches.ts), and
// checks everything again on save.

export type MatchFormCatalog = MatchCatalog;

type Choice = {
  categoryId: string;
  stageId: string;
  zone: string;
  sideA: string;
  sideB: string;
};

export type RefillPlan = {
  /** Whether the zone field shows: a group match of a category with zones. */
  showZone: boolean;
  zones: { value: string; label: string }[];
  /** The zone kept, or "" when it does not fit any more. */
  zone: string;
  /** The side options after "A definir". */
  sides: { value: string; label: string }[];
  /** The sides kept, or "" ("A definir") when they do not fit any more. */
  sideA: string;
  sideB: string;
};

/** What the zone and side selects offer for `choice`. Pure. */
export function refillPlan(
  catalog: MatchFormCatalog,
  choice: Choice
): RefillPlan {
  const category = catalog.categories[choice.categoryId] ?? {
    zones: [],
    pairs: [],
  };
  const showZone =
    choice.stageId === catalog.groupStage && category.zones.length > 0;
  const zone =
    showZone && category.zones.includes(choice.zone) ? choice.zone : "";
  const sides = category.pairs
    .filter(pair => !showZone || zone === "" || pair.zone === zone)
    .map(pair => ({ value: pair.value, label: pair.label }));
  const keep = (side: string) =>
    sides.some(option => option.value === side) ? side : "";
  return {
    showZone,
    zones: category.zones.map(z => ({ value: z, label: `Zona ${z}` })),
    zone,
    sides,
    sideA: keep(choice.sideA),
    sideB: keep(choice.sideB),
  };
}

function fill(
  select: HTMLSelectElement,
  first: { value: string; label: string },
  options: { value: string; label: string }[],
  value: string
) {
  select.replaceChildren(
    ...[first, ...options].map(
      option =>
        new Option(option.label, option.value, false, option.value === value)
    )
  );
  select.value = value;
}

/**
 * Refills the zone and side selects of the match form for what is chosen
 * now. Side selects that are not there (a match with a result keeps its
 * sides) are left alone. With `showOnly`, as the page loads, only the zone
 * field is shown or hidden: the server's options stay (they may name a
 * chosen pair of another category next to its error).
 */
export function refillMatchForm(
  form: HTMLFormElement,
  catalog: MatchFormCatalog,
  { showOnly = false }: { showOnly?: boolean } = {}
): void {
  const select = (name: string) => {
    const field = form.elements.namedItem(name);
    return field instanceof HTMLSelectElement ? field : undefined;
  };
  const value = (name: string) => {
    const field = form.elements.namedItem(name);
    return field instanceof HTMLSelectElement ||
      field instanceof HTMLInputElement
      ? field.value
      : "";
  };
  const plan = refillPlan(catalog, {
    categoryId: value("categoryId"),
    stageId: value("stageId"),
    zone: value("zone"),
    sideA: value("sideA"),
    sideB: value("sideB"),
  });

  const zoneField = form.querySelector<HTMLElement>("[data-match-zone]");
  if (zoneField) zoneField.hidden = !plan.showZone;
  if (showOnly) return;
  const zone = select("zone");
  if (zone)
    fill(zone, { value: "", label: "Elegí la zona" }, plan.zones, plan.zone);
  for (const name of ["sideA", "sideB"] as const) {
    const side = select(name);
    if (side)
      fill(side, { value: "", label: "A definir" }, plan.sides, plan[name]);
  }
}
