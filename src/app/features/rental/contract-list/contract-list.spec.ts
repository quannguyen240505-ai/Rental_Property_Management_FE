import { provideHttpClient } from "@angular/common/http";
import { provideHttpClientTesting } from "@angular/common/http/testing";

import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { DemoDataService } from "../../../shared/demo-data.service";
import { RoomService } from "../../rooms/room.service";
import { of, Subject, throwError } from "rxjs";
import { vi } from "vitest";

import { ContractList } from "./contract-list";
import { RentalService } from "../rental.service";
import { RentalContract } from "../rental.model";

describe("ContractList", () => {
  let component: ContractList;
  let getContracts: ReturnType<typeof vi.fn>;

  const mockContracts: RentalContract[] = [
    {
      id: "contract-1",
      roomId: "room-1",
      tenantProfileId: "tenant-1",
      status: "DRAFT",
      startDate: "2026-12-01",
      endDate: "2027-12-01",
      rentAmount: 3500000,
      depositRequired: 7000000,
    },
  ];

  beforeEach(async () => {
    getContracts = vi.fn().mockReturnValue(of(mockContracts));

    await TestBed.configureTestingModule({
      imports: [ContractList],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: RoomService, useValue: { getById: () => of({ code: "QA303", title: "Fixture" }) } },
        { provide: DemoDataService, useValue: { tenant: () => of({ fullName: "Fixture" }) } },
        {
          provide: RentalService,
          useValue: { getContracts },
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ContractList);
    component = fixture.componentInstance;
  });

  it("should create component", () => {
    expect(component).toBeTruthy();
  });

  it("should load contracts successfully", () => {
    component.loadContracts();

    expect(getContracts).toHaveBeenCalledOnce();
    expect(component.contracts()).toEqual(mockContracts);
    expect(component.loading()).toBe(false);
    expect(component.errorMessage()).toBe("");
  });

  it("renders the same Vietnamese dates after reloading API data", () => {
    const apiResponse = [{ ...mockContracts[0], startDate: "2026-11-01", endDate: "2027-05-01" }];
    getContracts.mockImplementation(() => of(JSON.parse(JSON.stringify(apiResponse))));
    for (const attempt of [1, 2]) {
      const fixture = TestBed.createComponent(ContractList);
      fixture.detectChanges();
      const content: string = fixture.nativeElement.textContent;
      expect(content).toContain("01/11/2026");
      expect(content).toContain("01/05/2027");
      expect(getContracts).toHaveBeenCalledTimes(attempt);
      fixture.destroy();
    }
  });

  it("should handle 401 unauthorized error", () => {
    getContracts.mockReturnValue(throwError(() => ({ status: 401 })));

    component.loadContracts();

    expect(component.errorMessage()).not.toBe("");
    expect(component.loading()).toBe(false);
  });

  it("should handle 403 forbidden error", () => {
    getContracts.mockReturnValue(throwError(() => ({ status: 403 })));

    component.loadContracts();

    expect(component.errorMessage()).not.toBe("");
  });

  it("should handle backend connection error", () => {
    getContracts.mockReturnValue(throwError(() => ({ status: 0 })));

    component.loadContracts();

    expect(component.errorMessage()).not.toBe("");
    expect(component.loading()).toBe(false);
  });

  it("should prevent duplicate requests while loading", () => {
    const pendingRequest = new Subject<RentalContract[]>();
    getContracts.mockReturnValue(pendingRequest.asObservable());

    component.loadContracts();
    component.loadContracts();

    expect(getContracts).toHaveBeenCalledOnce();
    expect(component.loading()).toBe(true);

    pendingRequest.next(mockContracts);
    pendingRequest.complete();

    expect(component.loading()).toBe(false);
    expect(component.contracts()).toEqual(mockContracts);
  });
});
