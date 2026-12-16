/** Stock's counted quantity (P6.2.3): blank until counted; a count marks the line counted. */
import { EngineProvider, type SessionTransport } from "@novi/engine";
import { fireEvent, render as rtl } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import type { FieldProps } from "../src/contract";
import { CountedQuantityField } from "../src/NumberField";

const transport = {
  getSessionInfo: async () => ({ uid: 2, user_context: { lang: "en_US" } }),
  call: async () => [],
} as unknown as SessionTransport;
const render = (ui: ReactElement) =>
  rtl(
    <EngineProvider transport={transport} db="test">
      {ui}
    </EngineProvider>,
  );

const base = {
  name: "inventory_quantity",
  meta: { type: "float", string: "Counted" },
  options: {},
  mode: "edit",
  readonly: false,
  required: false,
  context: {},
  onChange: vi.fn(),
} as const;

describe("counted_quantity_widget", () => {
  it("is blank until counted, then sends the count with inventory_quantity_set", () => {
    const onChangeValues = vi.fn();
    const { getByRole } = render(
      <CountedQuantityField
        {...(base as unknown as FieldProps<number | false>)}
        value={0}
        values={{ inventory_quantity_set: false }}
        onChangeValues={onChangeValues}
      />,
    );
    const input = getByRole("textbox") as HTMLInputElement;
    expect(input.value).toBe("");
    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.blur(input);
    expect(onChangeValues).toHaveBeenCalledWith({ inventory_quantity: 0, inventory_quantity_set: true });
  });

  it("shows a count of 0 once counted", () => {
    const { getByRole } = render(
      <CountedQuantityField
        {...(base as unknown as FieldProps<number | false>)}
        value={0}
        values={{ inventory_quantity_set: true }}
      />,
    );
    expect((getByRole("textbox") as HTMLInputElement).value).toMatch(/^0[.,]00$/);
  });
});
