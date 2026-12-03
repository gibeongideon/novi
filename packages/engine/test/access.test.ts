import { describe, expect, it } from "vitest";

import { allowed } from "../src/access.js";

describe("access (P2.15)", () => {
  it("needs both Odoo's rights and the view's permission", () => {
    expect(allowed({ create: false, write: false, unlink: false }, {})).toEqual({
      create: false,
      edit: false,
      delete: false,
      duplicate: false,
      archive: false,
    });
    expect(allowed({ create: true, write: true, unlink: true }, { create: false, delete: false })).toEqual({
      create: false,
      edit: true,
      delete: false,
      duplicate: false,
      archive: true,
    });
    expect(allowed({ create: true, write: true, unlink: false }, { duplicate: false })).toMatchObject({
      create: true,
      duplicate: false,
      delete: false,
    });
  });

  it("while rights load, the view alone decides (Odoo still enforces every call)", () => {
    expect(allowed(undefined, { edit: false }).edit).toBe(false);
    expect(allowed(undefined, undefined).create).toBe(true);
  });
});
