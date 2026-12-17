import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import TournamentStatusNotice from "./TournamentStatusNotice";

describe("TournamentStatusNotice", () => {
  it("hides standalone tournament announcements", () => {
    const html = renderToStaticMarkup(
      <TournamentStatusNotice
        status={{
          importantMessage:
            "Fases finales confirmadas: repechajes el lunes, semifinales el martes y finales el jueves. Los cruces y horarios se publicarán más adelante.",
          updatedAt: "18 sept 2026, 17:21",
        }}
      />
    );

    expect(html).toBe("");
  });

  it("keeps delay notices and their messages in the operational notice", () => {
    const html = renderToStaticMarkup(
      <TournamentStatusNotice
        status={{
          delayMinutes: 30,
          importantMessage: "Llegar con anticipación",
        }}
      />
    );

    expect(html).toContain("Demora estimada: 30 min");
    expect(html).toContain("Llegar con anticipación");
    expect(html).toContain("border-l-4");
    expect(html).not.toContain("Información del torneo");
  });
});

describe("TournamentStatusNotice for the D1 tournament in progress", () => {
  const live = {
    delayMinutes: null,
    notice: null,
    noticeUpdatedAt: null,
  };

  it("shows the delay in large plain text, with the approved attendance advice", () => {
    const html = renderToStaticMarkup(
      <TournamentStatusNotice live={{ ...live, delayMinutes: 20 }} />
    );

    expect(html).toContain("Los partidos vienen con ~20 min de demora");
    expect(html).toContain(
      "Las parejas deben presentarse a su horario programado."
    );
    expect(html).toContain("text-xl");
    expect(html).toContain("border-l-4");
    expect(html).not.toContain("Aviso");
  });

  it("shows a notice on its own, with Actualizado and its time in Argentina under it", () => {
    const html = renderToStaticMarkup(
      <TournamentStatusNotice
        live={{
          ...live,
          notice: "Cancha 2 sin luz",
          noticeUpdatedAt: "2026-12-17T18:40:00.000Z",
        }}
      />
    );

    expect(html).toContain("Cancha 2 sin luz");
    // Plain text, no prefix; the time under it, small and muted.
    expect(html).not.toContain("Aviso");
    expect(html).toMatch(
      /<p class="text-foreground\/65 mt-3 text-xs">Actualizado 15:40<\/p>/
    );
    expect(html).not.toContain("demora");
  });

  it("renders the notice as text, never as HTML", () => {
    const html = renderToStaticMarkup(
      <TournamentStatusNotice
        live={{
          ...live,
          notice: '<img src=x onerror="alert(1)"><b>Llueve</b>',
          noticeUpdatedAt: "2026-12-17T18:40:00.000Z",
        }}
      />
    );

    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;Llueve&lt;/b&gt;");
  });

  it("is hidden when there is neither a delay nor a notice", () => {
    expect(renderToStaticMarkup(<TournamentStatusNotice live={live} />)).toBe(
      ""
    );
  });
});
