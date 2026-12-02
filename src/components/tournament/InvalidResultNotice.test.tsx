import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import InvalidResultNotice from "./InvalidResultNotice";

describe("InvalidResultNotice", () => {
  it("shows the visible text Error de carga with the typed value", () => {
    const html = renderToStaticMarkup(<InvalidResultNotice raw="2115" />);

    expect(html).toContain("Error de carga");
    expect(html).toContain("2115");
  });
});
