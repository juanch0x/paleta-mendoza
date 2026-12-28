import { MATCH_MESSAGES } from "../../../domain/match-validation";
import type { MatchCatalog } from "../../../server/admin/tournament-matches";

// The match form's inline script, split in two: `refillPlan` decides what
// shows and what the zone and side selects offer for what is chosen (pure,
// tested), and `refillMatchForm` applies it to the page. The server builds
// the same form with the same rules (`formParts` in tournament-matches.ts),
// and checks everything again on save.
//
// The form reveals its fields step by step: the sides (and the note) only
// once a category is chosen and, for a group match, a zone. A hidden field
// is also disabled, so it is never posted.

export type MatchFormCatalog = MatchCatalog;

type Choice = {
  categoryId: string;
  stageId: string;
  zone: string;
  sideA: string;
  sideB: string;
};

/** The select that changed: a new category or zone clears both sides. */
export type ChangedField = "categoryId" | "stageId" | "zone";

export type RefillPlan = {
  /** Whether the zone field shows: a group match of a category with zones. */
  showZone: boolean;
  /** Whether the side selects and the note show. */
  showSides: boolean;
  /**
   * A group match of a category whose pairs have no zones: the notice that
   * explains zone A, with the link to that category's pairs.
   */
  noZones?: { categoryName: string; href: string };
  zones: { value: string; label: string }[];
  /** The zone kept, or "" when it does not fit any more. */
  zone: string;
  /** The side options after "A definir". */
  sides: { value: string; label: string }[];
  /** The sides kept, or "" ("A definir") when they do not fit any more. */
  sideA: string;
  sideB: string;
};

/**
 * What the form shows and offers for `choice`, after `changed` changed (or
 * as it is, without `changed`). A new category or zone clears both sides,
 * so a pair that no longer belongs can never stay chosen. As on the server
 * (`formSteps`), the sides always show on an edit, and while a side is
 * chosen, so a chosen pair is never hidden and dropped. Pure.
 */
export function refillPlan(
  catalog: MatchFormCatalog,
  choice: Choice,
  { mode, changed }: { mode: "new" | "edit"; changed?: ChangedField }
): RefillPlan {
  const category = catalog.categories[choice.categoryId];
  const zones = category?.zones ?? [];
  const group = choice.stageId === catalog.groupStage;
  const showZone = category !== undefined && group && zones.length > 0;
  const zone = showZone && zones.includes(choice.zone) ? choice.zone : "";
  const sides = (category?.pairs ?? [])
    .filter(pair => !showZone || zone === "" || pair.zone === zone)
    .map(pair => ({ value: pair.value, label: pair.label }));
  const clear = changed === "categoryId" || changed === "zone";
  const keep = (side: string) =>
    !clear && sides.some(option => option.value === side) ? side : "";
  const sideA = keep(choice.sideA);
  const sideB = keep(choice.sideB);
  const showSides =
    mode === "edit" ||
    sideA !== "" ||
    sideB !== "" ||
    (category !== undefined && (!group || zone !== ""));
  return {
    showZone,
    showSides,
    ...(category &&
      group &&
      zones.length === 0 && {
        noZones: { categoryName: category.name, href: category.pairsHref },
      }),
    zones: zones.map(z => ({ value: z, label: `Zona ${z}` })),
    zone,
    sides,
    sideA,
    sideB,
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

/** Shows or hides a step of the form; a hidden step is disabled too. */
function toggle(step: HTMLFieldSetElement | null, show: boolean) {
  if (!step) return;
  step.hidden = !show;
  step.disabled = !show;
}

/**
 * Refills the match form after `changed` changed: shows or hides the zone,
 * the sides and the zone A notice, and refills the zone and side selects.
 * Side selects that are not there (a match with a result keeps its sides)
 * are left alone, and then the note always shows.
 */
export function refillMatchForm(
  form: HTMLFormElement,
  catalog: MatchFormCatalog,
  changed: ChangedField
): void {
  const mode = form.dataset.mode === "edit" ? "edit" : "new";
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
  const plan = refillPlan(
    catalog,
    {
      categoryId: value("categoryId"),
      stageId: value("stageId"),
      zone: value("zone"),
      sideA: value("sideA"),
      sideB: value("sideB"),
    },
    { mode, changed }
  );

  const step = (name: string) =>
    form.querySelector<HTMLFieldSetElement>(`fieldset[data-match-${name}]`);
  toggle(step("zone"), plan.showZone);
  const hasSides = select("sideA") !== undefined;
  toggle(step("sides"), plan.showSides);
  toggle(step("note"), plan.showSides || !hasSides);

  // The notice repeats the stage error's text, so it shows its own text
  // only once the user changed something since that error.
  const notice = form.querySelector<HTMLElement>("[data-match-no-zones]");
  if (notice) {
    notice.hidden = !plan.noZones;
    const text = notice.querySelector<HTMLElement>("[data-no-zones-text]");
    const link = notice.querySelector("a");
    if (plan.noZones) {
      if (text) {
        text.hidden = false;
        text.textContent = MATCH_MESSAGES.groupWithoutZones(
          plan.noZones.categoryName
        );
      }
      if (link) {
        link.href = plan.noZones.href;
        link.textContent = `Ir a las parejas de ${plan.noZones.categoryName}`;
      }
    }
  }

  const zone = select("zone");
  if (zone)
    fill(zone, { value: "", label: "Elegí la zona" }, plan.zones, plan.zone);
  for (const name of ["sideA", "sideB"] as const) {
    const side = select(name);
    if (side)
      fill(side, { value: "", label: "A definir" }, plan.sides, plan[name]);
  }
}
