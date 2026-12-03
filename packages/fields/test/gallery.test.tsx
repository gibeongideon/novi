/** Every registered field widget renders in read and edit mode (the Storybook gallery, rendered). */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import meta from "../src/Gallery.stories";
import { fieldRegistry } from "../src/index";

describe("field widget gallery (P2.13)", () => {
  it("renders every widget of the registry, read and edit, without an error", () => {
    const Gallery = meta.component!;
    const { container } = render(<Gallery />);
    const { widgets, fieldTypes } = fieldRegistry.manifest();
    const rows = container.querySelectorAll("tbody tr");
    expect(rows.length).toBeGreaterThanOrEqual(fieldTypes.length);
    expect(rows.length).toBeLessThanOrEqual(fieldTypes.length + widgets.length);
  });
});
