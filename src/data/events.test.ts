import { describe, expect, it } from "vitest";

import { eventRegistrySchema, eventSchema, events, getEvent } from "./events";

const validEvent = {
  slug: "demo-2026",
  nombre: "Torneo Demo",
  nombreMenu: "Demo",
  club: "gimnasia-y-esgrima",
  puntuacion: { mejorDe: 1, tantos: [21] },
  enMenu: true,
  categorias: ["A", "B"],
  fuente: {
    tipo: "sheet",
    parejasUrl: "https://example.com/parejas.csv",
    partidosUrl: "https://example.com/partidos.csv",
  },
};

describe("event schema", () => {
  it("accepts a valid event with an optional status URL", () => {
    expect(eventSchema.safeParse(validEvent).success).toBe(true);
    expect(
      eventSchema.safeParse({
        ...validEvent,
        fuente: {
          ...validEvent.fuente,
          estadoUrl: "https://example.com/estado.csv",
        },
      }).success
    ).toBe(true);
  });

  it("accepts the reserved archive source", () => {
    expect(
      eventSchema.safeParse({ ...validEvent, fuente: { tipo: "archivo" } })
        .success
    ).toBe(true);
  });

  it("rejects an unknown club", () => {
    expect(
      eventSchema.safeParse({ ...validEvent, club: "no-such-club" }).success
    ).toBe(false);
  });

  it("rejects a scoring rule whose targets do not match its sets", () => {
    expect(
      eventSchema.safeParse({
        ...validEvent,
        puntuacion: { mejorDe: 3, tantos: [21] },
      }).success
    ).toBe(false);
  });

  it("rejects a sheet source without the required URLs", () => {
    expect(
      eventSchema.safeParse({
        ...validEvent,
        fuente: { tipo: "sheet", parejasUrl: "https://example.com/p.csv" },
      }).success
    ).toBe(false);
  });

  it("rejects duplicate slugs in the registry", () => {
    expect(
      eventRegistrySchema.safeParse([validEvent, { ...validEvent }]).success
    ).toBe(false);
    expect(eventRegistrySchema.safeParse([validEvent]).success).toBe(true);
  });
});

describe("event registry", () => {
  it("declares Torneo Núcleo GYE, hidden from the menu", () => {
    const event = getEvent("nucleo-gye-2026");

    expect(event).toMatchObject({
      nombre: "Torneo Núcleo GYE",
      nombreMenu: "Núcleo GYE",
      club: "gimnasia-y-esgrima",
      puntuacion: { mejorDe: 1, tantos: [21] },
      enMenu: false,
      categorias: ["Núcleo A", "Núcleo B", "Goma"],
    });
    expect(events).toContain(event);
  });

  it("reads every sheet tab with an explicit header row", () => {
    const source = getEvent("nucleo-gye-2026")?.fuente;

    if (source?.tipo !== "sheet") throw new Error("expected a sheet source");
    for (const url of [
      source.parejasUrl,
      source.partidosUrl,
      source.estadoUrl,
    ]) {
      expect(new URL(url!).searchParams.get("tqx")).toBe("out:csv");
      expect(new URL(url!).searchParams.get("headers")).toBe("1");
    }
  });
});
