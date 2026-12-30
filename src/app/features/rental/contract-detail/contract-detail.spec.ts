import { provideHttpClient } from "@angular/common/http";

import { TestBed } from "@angular/core/testing";
import { ActivatedRoute, Router } from "@angular/router";
import { of, throwError } from "rxjs";
import { vi } from "vitest";

import { ContractDetail } from "./contract-detail";
import { DemoDataService } from "../../../shared/demo-data.service";
import { PaymentService } from "../../payment/payment.service";
import { RoomService } from "../../rooms/room.service";
import { RentalService } from "../rental.service";
import {
  RentalContract,
  DepositSummary,
  CheckoutSettlement,
} from "../rental.model";

describe("ContractDetail", () => {
  let component: ContractDetail;
  let byHold: ReturnType<typeof vi.fn>;
  let rentalService: {
    getContractById: ReturnType<typeof vi.fn>;
    getAppliedDeposits: ReturnType<typeof vi.fn>;
    activateContract: ReturnType<typeof vi.fn>;
    applyDeposit: ReturnType<typeof vi.fn>;
    checkoutContract: ReturnType<typeof vi.fn>;
    getSettlement: ReturnType<typeof vi.fn>;
  };

  const mockContract: RentalContract = {
    id: "contract-1",
    roomId: "room-1",
    tenantProfileId: "tenant-1",
    status: "DRAFT",
    startDate: "2026-12-01",
    endDate: "2027-12-01",
    rentAmount: 3500000,
    depositRequired: 7000000,
  };

  const mockDeposit: DepositSummary = {
    contractId: "contract-1",
    depositRequired: 7000000,
    depositApplied: 7000000,
    depositRemaining: 0,
  };

  const mockSettlement: CheckoutSettlement = {
    id: "settlement-1",
    contractId: "contract-1",
    contractStatus: "ACTIVE",
    checkoutDate: "2027-12-01",
    appliedDeposit: null,
    deductionAmount: null,
    refundDue: null,
    usedRoomOnCheckoutDate: false,
    notes: null,
  };

  beforeEach(async () => {
    byHold = vi.fn().mockReturnValue(of([]));
    rentalService = {
      getContractById: vi.fn().mockReturnValue(of(mockContract)),
      getAppliedDeposits: vi.fn().mockReturnValue(of({ summary: mockDeposit, receipts: [] })),
      activateContract: vi
        .fn()
        .mockReturnValue(of({ ...mockContract, status: "ACTIVE" })),
      applyDeposit: vi.fn().mockReturnValue(of(mockDeposit)),
      checkoutContract: vi.fn().mockReturnValue(of(mockSettlement)),
      getSettlement: vi.fn().mockReturnValue(of(mockSettlement)),
    };

    await TestBed.configureTestingModule({
      imports: [ContractDetail],
      providers: [
        provideHttpClient(),
        { provide: RentalService, useValue: rentalService },
        { provide: DemoDataService, useValue: {
          tenant: () => of({ userId: "customer-1", fullName: "Test tenant" }),
        } },
        { provide: RoomService, useValue: {
          getById: () => of({ propertyId: "property-1", code: "M302", title: "Test room" }),
        } },
        { provide: PaymentService, useValue: { byHold } },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: {
                get: (key: string) => (key === "id" ? "contract-1" : null),
              },
            },
          },
        },
        {
          provide: Router,
          useValue: {},
        },
      ],
    })
      .overrideComponent(ContractDetail, {
        set: { template: "" },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(ContractDetail);
    component = fixture.componentInstance;
  });

  it("should create component", () => {
    expect(component).toBeTruthy();
  });

  it("should load contract details", () => {
    component.ngOnInit();

    expect(rentalService.getContractById).toHaveBeenCalledWith("contract-1");
    expect(component.contract()).toEqual(mockContract);
  });

  it("should load deposit summary", () => {
    component.loadDepositSummary("contract-1");

    expect(rentalService.getAppliedDeposits).toHaveBeenCalledWith("contract-1");
    expect(component.depositSummary()).toEqual(mockDeposit);
  });

  it("should handle contract not found", () => {
    rentalService.getContractById.mockReturnValue(
      throwError(() => ({ status: 404 })),
    );

    component.loadContract("missing-id");

    expect(component.errorMessage()).toContain("Không tìm thấy hợp đồng");
  });

  it("should prevent activation when contract is not DRAFT", () => {
    component.contract.set({
      ...mockContract,
      status: "ACTIVE",
    });

    component.activateContract();

    expect(rentalService.activateContract).not.toHaveBeenCalled();
  });

  it("should activate DRAFT contract after confirmation", () => {
    component.contract.set(mockContract);
    component.depositSummary.set(mockDeposit);

    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    component.activateContract();

    expect(rentalService.activateContract).toHaveBeenCalledWith("contract-1");
    expect(component.contract()?.status).toBe("ACTIVE");

    confirmSpy.mockRestore();
  });

  it("loads only the verified receipt matching the draft hold and its identities", () => {
    component.contract.set({ ...mockContract, holdId: "hold-1" });
    const receipt = {
      id: "receipt-1", status: "OWNER_VERIFIED", holdId: "hold-1", roomId: "room-1",
      customerId: "customer-1", propertyId: "property-1",
    };
    byHold.mockReturnValue(of([
      receipt, { ...receipt, id: "other-hold", holdId: "hold-2" },
      { ...receipt, id: "other-customer", customerId: "customer-2" },
      { ...receipt, id: "other-property", propertyId: "property-2" },
      { ...receipt, id: "reported", status: "REPORTED" },
    ]));
    component.loadReceipts();
    expect(byHold).toHaveBeenCalledExactlyOnceWith("hold-1");
    expect(component.availableReceipts()).toEqual([receipt]);
  });

  it("does not query hold receipts for a draft created without a hold", () => {
    component.contract.set(mockContract);
    component.loadReceipts();
    expect(byHold).not.toHaveBeenCalled();
    expect(component.availableReceipts()).toEqual([]);
  });

  it("reads the ledger after POST and blocks applying the acknowledged receipt again", () => {
    component.contract.set({ ...mockContract, holdId: "hold-1" });
    component.depositSummary.set({ ...mockDeposit, depositApplied: 3500000, depositRemaining: 3500000 });
    const receipt = {
      id: "receipt-1", status: "OWNER_VERIFIED", holdId: "hold-1", roomId: "room-1",
      customerId: "customer-1", propertyId: "property-1", amount: 3500000, receiptCode: "PT-M302",
    };
    byHold.mockReturnValue(of([receipt]));
    component.loadReceipts();

    expect(component.appliedHoldReceipts()).toEqual([]);
    expect(component.depositProgress()).toBe(50);
    expect(component.selectableReceipts()).toEqual([receipt]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    rentalService.getAppliedDeposits.mockReturnValue(of({
      summary: mockDeposit,
      receipts: [{ depositId: "row", receiptId: receipt.id, receiptCode: "PT-M302",
        sourceType: "HOLD", appliedAmount: 3500000, status: "APPLIED" }],
    }));
    component.selectedReceipt = receipt.id;
    component.applyDeposit();
    expect(rentalService.getAppliedDeposits).toHaveBeenCalledExactlyOnceWith(mockContract.id);
    expect(component.appliedHoldReceipts()[0]?.receiptId).toBe(receipt.id);
    expect(component.depositProgress()).toBe(100);
    expect(component.selectableReceipts()).toEqual([]);
    component.selectedReceipt = receipt.id;
    component.applyDeposit();
    expect(rentalService.applyDeposit).toHaveBeenCalledExactlyOnceWith(mockContract.id, receipt.id);
    confirm.mockRestore();
  });

  it("reads an applied receipt when reopening a contract without sending any POST", () => {
    rentalService.getContractById.mockReturnValue(of({ ...mockContract, holdId: "hold-1" }));
    const applied = { depositId: "row", receiptId: "hold-receipt", receiptCode: "PT-READ",
      sourceType: "HOLD", appliedAmount: 3500000, status: "APPLIED" };
    byHold.mockReturnValue(of([{ id: "hold-receipt", status: "OWNER_VERIFIED", holdId: "hold-1",
      roomId: "room-1", customerId: "customer-1", propertyId: "property-1", amount: 3500000 }]));
    rentalService.getAppliedDeposits.mockReturnValue(of({
      summary: { ...mockDeposit, depositApplied: 3500000, depositRemaining: 3500000 }, receipts: [applied],
    }));
    component.ngOnInit();
    expect(component.appliedHoldReceipts()).toEqual([applied]);
    expect(component.selectableReceipts()).toEqual([]);
    expect(rentalService.applyDeposit).not.toHaveBeenCalled();
  });

  it("does not activate a DRAFT while its deposit is short", () => {
    component.contract.set(mockContract);
    component.depositSummary.set({ ...mockDeposit, depositApplied: 0, depositRemaining: 7000000 });
    component.activateContract();
    expect(rentalService.activateContract).not.toHaveBeenCalled();
  });

  it("reads the persisted ACTIVE status after a lost activation response", () => {
    component.contract.set(mockContract);
    component.depositSummary.set(mockDeposit);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    rentalService.activateContract.mockReturnValue(throwError(() => ({ status: 503 })));
    rentalService.getContractById.mockReturnValue(of({ ...mockContract, status: "ACTIVE" }));

    component.activateContract();

    expect(rentalService.getContractById).toHaveBeenCalledExactlyOnceWith(mockContract.id);
    expect(rentalService.activateContract).toHaveBeenCalledOnce();
    expect(component.contract()?.status).toBe("ACTIVE");
    confirm.mockRestore();
  });

  it("should prevent checkout when contract is DRAFT", () => {
    component.contract.set(mockContract);

    component.checkoutContract();

    expect(rentalService.checkoutContract).not.toHaveBeenCalled();
  });

  it("should checkout ACTIVE contract successfully", () => {
    component.contract.set({
      ...mockContract,
      status: "ACTIVE",
    });
    component.depositSummary.set(mockDeposit);
    component.checkoutDate.set("2027-12-01");
    component.usedRoomOnCheckoutDate.set(false);

    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    component.checkoutContract();

    expect(rentalService.checkoutContract).toHaveBeenCalledOnce();
    expect(rentalService.checkoutContract).toHaveBeenCalledWith("contract-1", {
      checkoutDate: "2027-12-01", usedRoomOnCheckoutDate: false, notes: null,
    });
    expect(component.contract()?.status).toBe("ACTIVE");
    expect(component.settlement()?.refundDue).toBeNull();

    confirmSpy.mockRestore();
  });

  it("requires confirmation of checkout-day room use", () => {
    component.contract.set({
      ...mockContract,
      status: "ACTIVE",
    });
    component.depositSummary.set(mockDeposit);
    component.checkoutDate.set("2027-12-01");

    component.checkoutContract();

    expect(rentalService.checkoutContract).not.toHaveBeenCalled();
    expect(component.checkoutError()).not.toBe("");
  });

  it("loads an existing checkout handover", () => {
    component.loadSettlement("contract-1");

    expect(rentalService.getSettlement).toHaveBeenCalledWith("contract-1");
    expect(component.settlement()).toEqual(mockSettlement);
  });
});
