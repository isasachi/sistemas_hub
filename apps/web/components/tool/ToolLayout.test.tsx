import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RehacerButton } from "./ToolLayout";

describe("RehacerButton", () => {
  it("renderiza el botón Rehacer habilitado por defecto y respeta disabled", () => {
    const html = renderToStaticMarkup(<RehacerButton onConfirm={vi.fn()} />);
    expect(html).toContain("Rehacer");
    expect(html).not.toContain('disabled=""');

    const htmlDisabled = renderToStaticMarkup(<RehacerButton onConfirm={vi.fn()} disabled />);
    expect(htmlDisabled).toContain("disabled");
  });
});
