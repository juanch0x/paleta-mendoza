// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { setUpPlayerFilter } from "./player-filter";

// `setUpPlayerFilter` on a list shaped as src/pages/admin/jugadores/
// index.astro draws it: the same ids and `data-` hooks. Keep the two in step.

const PLAYERS = [
  { name: "Ana Gómez", category: "primera", position: "delantero" },
  { name: "Bruno Núñez", category: "segunda", position: "zaguero" },
  { name: "Carla Díaz", category: "primera", position: "" },
  { name: "Darío Sosa", category: "", position: "zaguero" },
];

function drawList() {
  document.body.innerHTML = `
    <input id="player-filter" type="search" />
    <select id="category-filter">
      <option value="">Todas</option>
      <option value="primera">Primera</option>
      <option value="segunda">Segunda</option>
      <option value="sin-cargar">Sin cargar</option>
    </select>
    <select id="position-filter">
      <option value="">Todas</option>
      <option value="delantero">Delantero</option>
      <option value="zaguero">Zaguero</option>
      <option value="sin-cargar">Sin cargar</option>
    </select>
    <p id="player-count">4 jugadores</p>
    <ul id="player-list">
      ${PLAYERS.map(
        p =>
          `<li data-name="${p.name}" data-category="${p.category}" data-position="${p.position}">${p.name}</li>`
      ).join("")}
    </ul>
    <p id="player-empty" class="hidden">No hay jugadores con esos filtros.</p>
  `;
}

const field = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
// Not `field<HTMLSelectElement>`: the Workers types make HTMLSelectElement
// incompatible with that constraint (`remove()`).
function selectField(id: string): HTMLSelectElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLSelectElement)) throw new Error(id);
  return element;
}

function choose(id: string, value: string) {
  const select = selectField(id);
  select.value = value;
  select.dispatchEvent(new Event("change"));
}

function type(value: string) {
  const input = field<HTMLInputElement>("player-filter");
  input.value = value;
  input.dispatchEvent(new Event("input"));
}

const shown = () =>
  [...document.querySelectorAll<HTMLLIElement>("#player-list > li")]
    .filter(li => !li.hidden)
    .map(li => li.dataset.name);
const count = () => field("player-count").textContent;
const emptyShown = () => !field("player-empty").classList.contains("hidden");

describe("setUpPlayerFilter", () => {
  beforeEach(() => {
    drawList();
    setUpPlayerFilter(document);
  });

  it("shows everyone at first", () => {
    expect(shown()).toEqual(PLAYERS.map(p => p.name));
    expect(count()).toBe("4 jugadores");
    expect(emptyShown()).toBe(false);
  });

  it("shows only the players in the chosen category", () => {
    choose("category-filter", "primera");

    expect(shown()).toEqual(["Ana Gómez", "Carla Díaz"]);
    expect(count()).toBe("2 jugadores");
  });

  it("shows only the players in the chosen position", () => {
    choose("position-filter", "zaguero");

    expect(shown()).toEqual(["Bruno Núñez", "Darío Sosa"]);
  });

  it("shows only the players without a category or a position under Sin cargar", () => {
    choose("category-filter", "sin-cargar");
    expect(shown()).toEqual(["Darío Sosa"]);
    expect(count()).toBe("1 jugador");

    choose("category-filter", "");
    choose("position-filter", "sin-cargar");
    expect(shown()).toEqual(["Carla Díaz"]);
  });

  it("combines the name with the category and the position", () => {
    choose("category-filter", "primera");
    type("ana");
    expect(shown()).toEqual(["Ana Gómez"]);

    choose("position-filter", "zaguero");
    expect(shown()).toEqual([]);
  });

  it("shows the empty message when nothing matches, and hides it again", () => {
    choose("category-filter", "segunda");
    choose("position-filter", "delantero");
    expect(shown()).toEqual([]);
    expect(count()).toBe("0 jugadores");
    expect(emptyShown()).toBe(true);

    choose("position-filter", "zaguero");
    expect(emptyShown()).toBe(false);
  });

  it("shows everyone again when the filters are cleared", () => {
    choose("category-filter", "primera");
    choose("position-filter", "delantero");
    type("gomez");

    choose("category-filter", "");
    choose("position-filter", "");
    type("");

    expect(shown()).toEqual(PLAYERS.map(p => p.name));
    expect(emptyShown()).toBe(false);
  });

  it("applies values the browser restored before it ran", () => {
    drawList();
    selectField("category-filter").value = "segunda";
    setUpPlayerFilter(document);

    expect(shown()).toEqual(["Bruno Núñez"]);
  });
});
