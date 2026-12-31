import { TestBed } from "@angular/core/testing";
import { DRAFT_MANAGEMENT_ENABLED } from "./draft-management.config";

describe("DRAFT_MANAGEMENT_ENABLED", () => {
  it("defaults to false", () => {
    expect(TestBed.inject(DRAFT_MANAGEMENT_ENABLED)).toBe(false);
  });
});
