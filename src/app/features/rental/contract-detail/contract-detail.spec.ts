import { provideHttpClient } from "@angular/common/http";

import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { ActivatedRoute, Router } from "@angular/router";
import { of, Subject, throwError } from "rxjs";
import { vi } from "vitest";

import { ContractDetail } from "./contract-detail";
import { DRAFT_MANAGEMENT_ENABLED } from "../draft-management.config";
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
    updateDraft: ReturnType<typeof vi.fn>;
    cancelDraft: ReturnType<typeof vi.fn>;
    previewApplicableFees: ReturnType<typeof vi.fn>;
    confirmApplicableFees: ReturnType<typeof vi.fn>;
    getOccupancy: ReturnType<typeof vi.fn>;
    recordOccupancy: ReturnType<typeof vi.fn>;
    closeOccupancy: ReturnType<typeof vi.fn>;
    getBillingPeriods: ReturnType<typeof vi.fn>;
    certifyBillingContext: ReturnType<typeof vi.fn>;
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
    version: 0,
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
      updateDraft: vi.fn().mockReturnValue(of({ ...mockContract, version: 1 })),
      cancelDraft: vi.fn().mockReturnValue(of({ ...mockContract, status: "CANCELLED", version: 1 })),
      previewApplicableFees: vi.fn().mockReturnValue(of({
        contractId: "contract-1",
        propertyId: "property-1",
        effectiveDate: "2026-12-01",
        currency: "VND",
        applicableFees: ["ELECTRICITY", "WATER"],
        applicableFeesVersion: 0,
        applicableFeesFingerprint: "abc123fingerprint",
        policy: {
          policyId: "policy-1",
          version: 2,
          effectiveFrom: "2026-11-01",
          effectiveTo: null,
          changeReason: "Initial pricing",
          items: [
            { chargeCode: "ELECTRICITY", lineType: "ELECTRICITY", description: "Điện", unit: "KWH", unitPrice: 3500 },
            { chargeCode: "WATER", lineType: "WATER", description: "Nước", unit: "M3", unitPrice: 20000 },
          ],
        },
      })),
      confirmApplicableFees: vi.fn().mockReturnValue(of({
        contractId: "contract-1",
        propertyId: "property-1",
        effectiveDate: "2026-12-01",
        currency: "VND",
        applicableFees: ["ELECTRICITY", "WATER"],
        applicableFeesVersion: 1,
        applicableFeesFingerprint: "abc123fingerprint",
        policy: {
          policyId: "policy-1",
          version: 2,
          effectiveFrom: "2026-11-01",
          effectiveTo: null,
          changeReason: "Initial pricing",
          items: [],
        },
      })),
      getOccupancy: vi.fn().mockReturnValue(of([])),
      recordOccupancy: vi.fn().mockReturnValue(of({
        intervalId: "occ-1",
        occupantId: "customer-1",
        primary: true,
        occupiedFrom: "2026-12-01",
        occupiedToExclusive: null,
      })),
      closeOccupancy: vi.fn().mockReturnValue(of({
        intervalId: "occ-1",
        occupantId: "customer-1",
        primary: true,
        occupiedFrom: "2026-12-01",
        occupiedToExclusive: "2027-02-01",
      })),
      getBillingPeriods: vi.fn().mockReturnValue(of([])),
      certifyBillingContext: vi.fn().mockReturnValue(of({
        contractId: "contract-1",
        periodNumber: 1,
        periodStart: "2026-12-01",
        periodEndExclusive: "2027-01-01",
        occupancyCertified: true,
      })),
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

  it("keeps the latest contract when an earlier GET returns late", () => {
    const old = new Subject<RentalContract>();
    rentalService.getContractById.mockReturnValueOnce(old).mockReturnValueOnce(of({ ...mockContract, id: "contract-2" }));
    component.loadContract("contract-1");
    component.loadContract("contract-2");
    old.next(mockContract);
    old.complete();

    expect(component.contract()?.id).toBe("contract-2");
    expect(component.loading()).toBe(false);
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
    component.checkoutDate.set("01/12/2027");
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
    component.checkoutDate.set("01/12/2027");

    component.checkoutContract();

    expect(rentalService.checkoutContract).not.toHaveBeenCalled();
    expect(component.checkoutError()).not.toBe("");
  });

  it("loads an existing checkout handover", () => {
    component.contract.set({ ...mockContract, status: "ACTIVE" });
    component.loadSettlement("contract-1");

    expect(rentalService.getSettlement).toHaveBeenCalledWith("contract-1");
    expect(component.settlement()).toEqual(mockSettlement);
  });

  describe("Phase 2 safe DRAFT management", () => {
    const emptyDeposit: DepositSummary = {
      contractId: "contract-1",
      depositRequired: 7000000,
      depositApplied: 0,
      depositRemaining: 7000000,
    };

    let mockTopupPanel: ReturnType<typeof signal<unknown>>;
    const setTopupPanel = (overrides?: Partial<{
      contractId: string;
      loading: boolean;
      error: string;
      verifiedAmount: number | null;
      receipts: unknown[];
      busy: boolean;
    }>) => {
      if (!mockTopupPanel) {
        mockTopupPanel = signal<unknown>(undefined);
        (component as unknown as { topupPanel: unknown }).topupPanel = mockTopupPanel;
      }
      const panel = overrides === undefined ? undefined : {
        contractId: overrides.contractId ?? "contract-1",
        loading: () => overrides.loading ?? false,
        error: () => overrides.error ?? "",
        verifiedAmount: () => overrides.verifiedAmount !== undefined ? overrides.verifiedAmount : 0,
        receipts: () => overrides.receipts ?? [],
        busy: () => overrides.busy ?? false,
      };
      mockTopupPanel.set(panel);
    };

    beforeEach(() => {
      mockTopupPanel = signal<unknown>(undefined);
      (component as unknown as { topupPanel: unknown }).topupPanel = mockTopupPanel;
    });

    const enableDraftManagement = () => {
      Object.defineProperty(component, "draftManagementEnabled", { value: true, configurable: true });
    };

    it("fails closed by default when DRAFT_MANAGEMENT_ENABLED is false", () => {
      component.contract.set({ ...mockContract, version: 0 });
      component.depositSummary.set(emptyDeposit);
      component.appliedReceipts.set([]);
      setTopupPanel({});

      expect(component.draftManagementEnabled).toBe(false);
      expect(component.draftActionBlock()).toContain("tắt");
      component.openDraftEdit();
      component.cancelDraft();
      expect(component.editingDraft()).toBe(false);
      expect(rentalService.updateDraft).not.toHaveBeenCalled();
      expect(rentalService.cancelDraft).not.toHaveBeenCalled();
    });

    it("fails closed when topupPanel is missing, mismatched, loading, errored, unloaded, or has receipts", () => {
      enableDraftManagement();
      component.contract.set({ ...mockContract, version: 0 });
      component.depositSummary.set(emptyDeposit);
      component.appliedReceipts.set([]);

      setTopupPanel(undefined);
      expect(component.draftActionBlock()).toContain("Payment");

      setTopupPanel({ contractId: "other-contract" });
      expect(component.draftActionBlock()).toContain("Payment");

      setTopupPanel({ loading: true });
      expect(component.draftActionBlock()).toContain("Đang kiểm tra");

      setTopupPanel({ error: "Payment unavailable" });
      expect(component.draftActionBlock()).toContain("Chưa xác minh");

      setTopupPanel({ verifiedAmount: null });
      expect(component.draftActionBlock()).toContain("Chưa tải xong");

      setTopupPanel({ receipts: [{ id: "topup-1", status: "REPORTED" }] });
      expect(component.draftActionBlock()).toContain("phiếu thu cọc bổ sung");

      setTopupPanel({ receipts: [], verifiedAmount: 0 });
      expect(component.draftActionBlock()).toBe("");
    });

    it("edits an eligible DRAFT with dd/MM/yyyy parsed to ISO, expectedVersion, and clears stale fees preview", () => {
      enableDraftManagement();
      setTopupPanel({});
      component.contract.set({ ...mockContract, version: 2 });
      component.depositSummary.set(emptyDeposit);
      component.appliedReceipts.set([]);
      component.previewApplicableFees();
      expect(component.feesPreview()).not.toBeNull();

      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      const updated = {
        ...mockContract,
        startDate: "2026-11-01",
        endDate: "2027-05-01",
        rentAmount: 4000000,
        depositRequired: 4000000,
        version: 3,
      };
      rentalService.updateDraft.mockReturnValue(of(updated));

      component.openDraftEdit();
      component.editStartDate.set("01/11/2026");
      component.editEndDate.set("01/05/2027");
      component.editRentAmount.set("4000000");
      component.editDepositRequired.set("4000000");
      component.saveDraftEdit();

      expect(rentalService.updateDraft).toHaveBeenCalledExactlyOnceWith("contract-1", {
        expectedVersion: 2,
        startDate: "2026-11-01",
        endDate: "2027-05-01",
        rentAmount: 4000000,
        depositRequired: 4000000,
      });
      expect(component.contract()?.startDate).toBe("2026-11-01");
      expect(component.contract()?.endDate).toBe("2027-05-01");
      expect(component.contract()?.version).toBe(3);
      expect(component.editingDraft()).toBe(false);
      expect(component.feesPreview()).toBeNull();
      confirm.mockRestore();
    });

    it("cancels an eligible DRAFT with confirmation and expectedVersion", () => {
      enableDraftManagement();
      setTopupPanel({});
      component.contract.set({ ...mockContract, version: 1 });
      component.depositSummary.set(emptyDeposit);
      component.appliedReceipts.set([]);
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);

      component.cancelDraft();

      expect(rentalService.cancelDraft).toHaveBeenCalledExactlyOnceWith("contract-1", {
        expectedVersion: 1,
      });
      expect(component.contract()?.status).toBe("CANCELLED");
      expect(component.draftSuccess()).not.toBe("");
      confirm.mockRestore();
    });

    it("blocks edit and cancel for hold-linked DRAFT and applied-deposit DRAFT", () => {
      enableDraftManagement();
      setTopupPanel({});
      component.contract.set({ ...mockContract, holdId: "hold-1" });
      component.depositSummary.set(emptyDeposit);
      component.appliedReceipts.set([]);
      expect(component.draftActionBlock()).toContain("Hold");
      component.openDraftEdit();
      component.cancelDraft();
      expect(rentalService.updateDraft).not.toHaveBeenCalled();
      expect(rentalService.cancelDraft).not.toHaveBeenCalled();

      component.contract.set({ ...mockContract, holdId: null });
      component.depositSummary.set(mockDeposit);
      expect(component.draftActionBlock()).toContain("tiền cọc");
      component.cancelDraft();
      expect(rentalService.cancelDraft).not.toHaveBeenCalled();
    });

    it("blocks edit when applicable fees are confirmed", () => {
      enableDraftManagement();
      setTopupPanel({});
      component.contract.set({ ...mockContract, applicableFeesStatus: "CONFIRMED" });
      component.depositSummary.set(emptyDeposit);
      component.appliedReceipts.set([]);

      expect(component.draftEditBlock()).toContain("phí áp dụng");
      expect(component.draftActionBlock()).toBe("");
    });

    it("locks DRAFT actions during reload after 409 and requires reload if refresh fails", () => {
      enableDraftManagement();
      setTopupPanel({});
      component.contract.set({ ...mockContract, version: 0 });
      component.depositSummary.set(emptyDeposit);
      component.appliedReceipts.set([]);
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      const reload$ = new Subject<RentalContract>();
      rentalService.cancelDraft.mockReturnValue(
        throwError(() => ({ status: 409, error: { message: "CONTRACT_VERSION_CONFLICT" } })),
      );
      rentalService.getContractById.mockReturnValue(reload$.asObservable());

      component.cancelDraft();

      expect(component.draftReconciling()).toBe(true);
      expect(component.draftBusy()).toBe(true);
      expect(component.draftActionBlock()).toContain("Đang tải lại");

      reload$.error({ status: 500 });
      expect(component.draftReconciling()).toBe(false);
      expect(component.draftReloadRequired()).toBe(true);
      expect(component.draftActionBlock()).toContain("tải lại");
      expect(component.draftError()).toContain("Không thể tải lại");
      confirm.mockRestore();
    });

    it("does not re-POST on timeout and refreshes contract state", () => {
      enableDraftManagement();
      setTopupPanel({});
      component.contract.set({ ...mockContract, version: 0 });
      component.depositSummary.set(emptyDeposit);
      component.appliedReceipts.set([]);
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      rentalService.cancelDraft.mockReturnValue(throwError(() => ({ status: 0, error: null })));
      rentalService.getContractById.mockReturnValue(of({ ...mockContract, status: "CANCELLED", version: 1 }));

      component.cancelDraft();

      expect(rentalService.cancelDraft).toHaveBeenCalledOnce();
      expect(rentalService.getContractById).toHaveBeenCalledWith("contract-1");
      expect(component.draftError()).toContain("Chưa xác định được kết quả");
      expect(component.contract()?.status).toBe("CANCELLED");
      expect(component.draftReconciling()).toBe(false);
      expect(component.draftReloadRequired()).toBe(false);
      confirm.mockRestore();
    });

    it("ignores stale edit response after switching to another contract", () => {
      enableDraftManagement();
      setTopupPanel({});
      component.contract.set({ ...mockContract, version: 0 });
      component.depositSummary.set(emptyDeposit);
      component.appliedReceipts.set([]);
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      const edit$ = new Subject<RentalContract>();
      rentalService.updateDraft.mockReturnValue(edit$.asObservable());

      component.openDraftEdit();
      component.editStartDate.set("01/11/2026");
      component.editEndDate.set("01/05/2027");
      component.editRentAmount.set("4000000");
      component.editDepositRequired.set("4000000");
      component.saveDraftEdit();

      // Switch to contract-2 before slow response from contract-1 arrives
      const otherContract: RentalContract = { ...mockContract, id: "contract-2", rentAmount: 9999999, version: 5 };
      rentalService.getContractById.mockReturnValue(of(otherContract));
      component.loadContract("contract-2");

      edit$.next({ ...mockContract, id: "contract-1", rentAmount: 4000000, version: 1 });
      edit$.complete();

      expect(component.contract()?.id).toBe("contract-2");
      expect(component.contract()?.rentAmount).toBe(9999999);
      confirm.mockRestore();
    });
  });

  describe("Applicable Fees, Activation reasons, Occupancy & Billing Certification", () => {
    it("previews and confirms applicable fees with exact version, fingerprint, and policy metadata", () => {
      component.contract.set({ ...mockContract, applicableFeesStatus: "UNSPECIFIED" });
      component.depositSummary.set(mockDeposit);
      expect(component.activationBlock()).toContain("phí áp dụng");

      component.previewApplicableFees();
      expect(rentalService.previewApplicableFees).toHaveBeenCalledExactlyOnceWith(
        "contract-1",
        ["ELECTRICITY", "WATER"],
      );
      expect(component.feesPreview()?.policy.version).toBe(2);

      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      rentalService.getContractById.mockReturnValue(of({
        ...mockContract,
        applicableFees: ["ELECTRICITY", "WATER"],
        applicableFeesStatus: "CONFIRMED",
        applicableFeesVersion: 1,
        applicableFeesFingerprint: "abc123fingerprint",
      }));

      component.confirmApplicableFees();

      expect(rentalService.confirmApplicableFees).toHaveBeenCalledExactlyOnceWith("contract-1", {
        applicableFees: ["ELECTRICITY", "WATER"],
        expectedFeesVersion: 0,
        expectedFeesFingerprint: "abc123fingerprint",
        policyId: "policy-1",
        policyVersion: 2,
      });
      expect(component.contract()?.applicableFeesStatus).toBe("CONFIRMED");
      expect(component.activationBlock()).toBe("");
      confirm.mockRestore();
    });

    it("does not substitute a changed price policy for confirmed fees after reload", () => {
      const persisted: RentalContract = {
        ...mockContract, applicableFeesStatus: "CONFIRMED", applicableFees: ["ELECTRICITY", "WATER"],
        applicableFeesVersion: 1, applicableFeesFingerprint: "abc123fingerprint",
      };
      rentalService.getContractById.mockReturnValue(of(persisted));
      component.loadContract(persisted.id);
      expect(rentalService.previewApplicableFees).not.toHaveBeenCalled();

      const previewWithNewPrices = {
        contractId: persisted.id,
        propertyId: "property-1",
        effectiveDate: persisted.startDate,
        currency: "VND",
        applicableFees: ["ELECTRICITY", "WATER"],
        applicableFeesVersion: 1,
        applicableFeesFingerprint: "abc123fingerprint",
        policy: {
          policyId: "later-policy", version: 8, effectiveFrom: persisted.startDate, effectiveTo: null, changeReason: null,
          items: [{ chargeCode: "ELECTRICITY", lineType: "ELECTRICITY", description: "Điện", unit: "KWH", unitPrice: 5600 }],
        },
      };
      component.feesPreview.set(previewWithNewPrices);
      expect(component.contract()?.applicableFees).toEqual(["ELECTRICITY", "WATER"]);
      expect(component.confirmedFeeDetails()).toBeNull();
    });

    it("restores confirmed prices from the contract GET even when the preview has a later price", () => {
      const saved: RentalContract = {
        ...mockContract,
        applicableFeesStatus: "CONFIRMED",
        applicableFees: ["ELECTRICITY"],
        applicableFeesVersion: 1,
        applicableFeesFingerprint: "saved",
        applicableFeesPricingSnapshot: {
          propertyId: "property-1",
          currency: "VND",
          policy: {
            policyId: "original-policy", version: 2, effectiveFrom: mockContract.startDate,
            effectiveTo: null, changeReason: null,
            items: [{ chargeCode: "ELECTRICITY", lineType: "ELECTRICITY", description: "Điện", unit: "KWH", unitPrice: "9223372036854775807" }],
          },
        },
      };
      const later = {
        contractId: saved.id,
        propertyId: "property-1",
        effectiveDate: saved.startDate,
        currency: "VND",
        applicableFees: ["ELECTRICITY"],
        applicableFeesVersion: 1,
        applicableFeesFingerprint: "saved",
        policy: {
          policyId: "later-policy", version: 8, effectiveFrom: saved.startDate,
          effectiveTo: null, changeReason: null,
          items: [{ chargeCode: "ELECTRICITY", lineType: "ELECTRICITY", description: "Điện", unit: "KWH", unitPrice: 5600 }],
        },
      };
      component.feesPreview.set(later);
      rentalService.getContractById.mockReturnValue(of(saved));
      component.loadContract(saved.id);
      component.feesPreview.set(later);

      expect(component.confirmedFeeDetails()?.policy.policyId).toBe("original-policy");
      expect(component.confirmedFeeDetails()?.policy.version).toBe(2);
      const fee = component.confirmedFeeDetails()!.policy.items[0];
      expect(component.feeName(fee.chargeCode)).toBe("Điện");
      expect(component.feeUnit(fee.unit)).toBe("kWh");
      expect(component.confirmedFeeMoney(fee.unitPrice)).toBe("9.223.372.036.854.775.807");
      expect(rentalService.previewApplicableFees).not.toHaveBeenCalled();
    });

    it("reconciles a timed-out fee confirmation by reading the contract before another write", () => {
      component.contract.set({ ...mockContract, applicableFeesStatus: "UNSPECIFIED" });
      component.previewApplicableFees();
      vi.spyOn(window, "confirm").mockReturnValue(true);
      rentalService.confirmApplicableFees.mockReturnValue(throwError(() => ({ status: 503 })));
      const persisted = new Subject<RentalContract>();
      rentalService.getContractById.mockReturnValue(persisted);
      component.confirmApplicableFees();
      component.confirmApplicableFees();

      expect(rentalService.confirmApplicableFees).toHaveBeenCalledTimes(1);
      expect(rentalService.getContractById).toHaveBeenCalledWith("contract-1");
      expect(component.feesPreview()).toBeNull();
      persisted.next({ ...mockContract, applicableFeesStatus: "CONFIRMED", applicableFees: ["ELECTRICITY", "WATER"] });
      persisted.complete();
      expect(component.contract()?.applicableFeesStatus).toBe("CONFIRMED");
      expect(component.confirmedFeeDetails()).toBeNull();
      vi.restoreAllMocks();
    });

    it("clears stale preview when pricing policy changes before confirm (409 PRICING_PREVIEW_CHANGED)", () => {
      component.contract.set({ ...mockContract, applicableFeesStatus: "UNSPECIFIED" });
      component.previewApplicableFees();
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      rentalService.confirmApplicableFees.mockReturnValue(
        throwError(() => ({ status: 409, error: { message: "PRICING_PREVIEW_CHANGED" } })),
      );

      component.confirmApplicableFees();

      expect(component.feesPreview()).toBeNull();
      expect(component.feesError()).toContain("đã thay đổi trước khi xác nhận");
      confirm.mockRestore();
    });

    it("shows clear Vietnamese reason when activation returns APPLICABLE_FEES_NOT_CONFIRMED", () => {
      component.contract.set({ ...mockContract, applicableFeesStatus: "CONFIRMED" });
      component.depositSummary.set(mockDeposit);
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      rentalService.activateContract.mockReturnValue(
        throwError(() => ({ status: 409, error: { message: "APPLICABLE_FEES_NOT_CONFIRMED" } })),
      );

      component.activateContract();

      expect(component.activateError()).toContain("APPLICABLE_FEES_NOT_CONFIRMED");
      confirm.mockRestore();
    });

    it("records and closes occupancy intervals using dd/MM/yyyy parsed to ISO", () => {
      component.contract.set({ ...mockContract, status: "ACTIVE" });
      component.tenantUserId.set("customer-1");
      component.occupancyRole.set("primary");
      component.occupancyFrom.set("01/12/2026");

      component.recordOccupancy();

      expect(rentalService.recordOccupancy).toHaveBeenCalledExactlyOnceWith("contract-1", {
        occupantId: "customer-1",
        primary: true,
        occupiedFrom: "2026-12-01",
        occupiedToExclusive: null,
      });

      component.startCloseOccupancy("occ-1");
      component.closeDateInput.set("01/02/2027");
      component.submitCloseOccupancy("occ-1");

      expect(rentalService.closeOccupancy).toHaveBeenCalledExactlyOnceWith(
        "contract-1",
        "occ-1",
        "2027-02-01",
      );
    });

    it("certifies an eligible billing period and surfaces backend error if ineligible", () => {
      component.contract.set({ ...mockContract, status: "ACTIVE" });
      const periods = [1, 2].map(periodNumber => ({
        contractId: "contract-1", periodNumber, periodStart: "2027-01-01",
        periodEndExclusive: "2027-02-01", rentAmount: 10000, termsVersion: 1, occupancyCertified: false,
      }));
      rentalService.getBillingPeriods.mockReturnValue(of(periods));
      component.billingPeriods.set(periods);
      component.certificationNote.set("Đã xác minh thực tế");
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);

      component.certifyBillingPeriod(1);

      expect(rentalService.certifyBillingContext).toHaveBeenCalledExactlyOnceWith("contract-1", 1, {
        confirmed: true,
        certificationNote: "Đã xác minh thực tế",
      });
      expect(component.certifySuccess()).toContain("#1");

      rentalService.certifyBillingContext.mockReturnValue(
        throwError(() => ({ status: 409, error: { message: "Billing period has not ended yet" } })),
      );
      component.certificationNote.set("Đã xác minh thực tế");
      component.billingPeriods.set([periods[0], { ...periods[1], certificationDateBlock: "PERIOD_NOT_ENDED" }]);
      component.certifyBillingPeriod(2);
      expect(rentalService.certifyBillingContext).toHaveBeenCalledTimes(1);

      component.billingPeriods.set(periods);
      component.certifyBillingPeriod(2);
      expect(component.certifyError()).toContain("Billing period has not ended yet");
      confirm.mockRestore();
    });
  });
});
