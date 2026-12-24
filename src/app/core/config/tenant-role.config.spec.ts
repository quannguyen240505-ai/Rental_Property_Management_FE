import { TestBed } from "@angular/core/testing";
import { afterEach, describe, expect, it } from "vitest";
import { TENANT_ROLE_PROMOTION_ENABLED } from "./tenant-role.config";

describe("tenant promotion rollout gate", () => {
  afterEach(() => TestBed.resetTestingModule());
  it("is disabled in the shipped configuration", () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(TENANT_ROLE_PROMOTION_ENABLED)).toBe(false);
  });
});
