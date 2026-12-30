import { TestBed } from "@angular/core/testing";
import { throwError } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import { BillingService } from "./billing.service";
import { MeterEvidenceComponent } from "./meter-evidence.component";

describe("Meter evidence", () => {
  const id = "9a7ce3dc-4294-43a5-8db2-67a3fcc3eb45";
  function setup(url: string) {
    const meterEvidence = vi.fn().mockReturnValue(throwError(() => new Error("missing")));
    TestBed.configureTestingModule({ providers: [{ provide: BillingService, useValue: { meterEvidence } }] });
    const fixture = TestBed.createComponent(MeterEvidenceComponent);
    fixture.componentRef.setInput("evidenceUrl", url);
    fixture.detectChanges();
    return { fixture, meterEvidence };
  }

  it("uses the protected API only when the managed image is requested", () => {
    const { fixture, meterEvidence } = setup("/api/meter-readings/evidence/" + id);
    expect(meterEvidence).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector("button").click();
    fixture.detectChanges();
    expect(meterEvidence).toHaveBeenCalledWith(id);
    expect(fixture.nativeElement.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("renders legacy https links without loading them as inline images", () => {
    const { fixture, meterEvidence } = setup("https://example.invalid/old.png");
    expect(fixture.nativeElement.querySelector("a")?.href).toBe("https://example.invalid/old.png");
    expect(fixture.nativeElement.querySelector("img")).toBeNull();
    expect(meterEvidence).not.toHaveBeenCalled();
  });

  it("ignores executable schemes and traversal", () => {
    const { fixture } = setup("javascript:alert(1)");
    expect(fixture.nativeElement.querySelector("a, button, img")).toBeNull();
    fixture.componentRef.setInput("evidenceUrl", "/api/meter-readings/evidence/../secret");
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("a, button, img")).toBeNull();
  });
});
