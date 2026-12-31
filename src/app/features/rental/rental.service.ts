import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";

import {
  RentalContract,
  CreateRentalContractRequest,
  UpdateDraftContractRequest,
  CancelDraftContractRequest,
  ApplicableFeesPreview,
  ConfirmApplicableFeesRequest,
  OccupancyIntervalRecord,
  RecordOccupancyRequest,
  BillingPeriodRecord,
  CertifyOccupancyRequest,
  OccupancyCertificationResponse,
  DepositSummary,
  AppliedDeposits,
  CheckoutRequest,
  CheckoutSettlement,
} from "./rental.model";

@Injectable({
  providedIn: "root",
})
export class RentalService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = "/api/contracts";

  // Lấy danh sách hợp đồng
  getContracts() {
    return this.http.get<RentalContract[]>(this.baseUrl);
  }

  // Lấy chi tiết hợp đồng
  getContractById(id: string) {
    return this.http.get<RentalContract>(
      `${this.baseUrl}/${encodeURIComponent(id)}`,
    );
  }

  // Tạo hợp đồng DRAFT
  createContract(payload: CreateRentalContractRequest) {
    return this.http.post<RentalContract>(this.baseUrl, payload);
  }

  // Sửa điều khoản hợp đồng DRAFT hợp lệ
  updateDraft(id: string, payload: UpdateDraftContractRequest) {
    return this.http.patch<RentalContract>(
      `${this.baseUrl}/${encodeURIComponent(id)}`,
      payload,
    );
  }

  // Hủy hợp đồng DRAFT hợp lệ
  cancelDraft(id: string, payload: CancelDraftContractRequest) {
    return this.http.post<RentalContract>(
      `${this.baseUrl}/${encodeURIComponent(id)}/cancel`,
      payload,
    );
  }

  // Xem tổng tiền cọc
  getDepositSummary(id: string) {
    return this.http.get<DepositSummary>(
      `${this.baseUrl}/${encodeURIComponent(id)}/deposit-summary`,
    );
  }

  getAppliedDeposits(id: string) {
    return this.http.get<AppliedDeposits>(
      this.baseUrl + "/" + encodeURIComponent(id) + "/deposits",
    );
  }

  applyDeposit(id: string, receiptId: string) {
    return this.http.post<DepositSummary>(
      `${this.baseUrl}/${encodeURIComponent(id)}/deposits`,
      { receiptId },
    );
  }

  applyTopup(id: string, receiptId: string) {
    return this.http.post<DepositSummary>(
      `${this.baseUrl}/${encodeURIComponent(id)}/deposits/topups`,
      { receiptId },
    );
  }

  // Xem trước phí áp dụng
  previewApplicableFees(id: string, applicableFees: string[]) {
    return this.http.post<ApplicableFeesPreview>(
      `${this.baseUrl}/${encodeURIComponent(id)}/applicable-fees/preview`,
      { applicableFees },
    );
  }

  // Xác nhận phí áp dụng
  confirmApplicableFees(id: string, payload: ConfirmApplicableFeesRequest) {
    return this.http.post<ApplicableFeesPreview>(
      `${this.baseUrl}/${encodeURIComponent(id)}/applicable-fees/confirm`,
      payload,
    );
  }

  // Danh sách khoảng cư trú của hợp đồng
  getOccupancy(id: string) {
    return this.http.get<OccupancyIntervalRecord[]>(
      `${this.baseUrl}/${encodeURIComponent(id)}/occupancy`,
    );
  }

  // Ghi nhận khoảng cư trú
  recordOccupancy(id: string, payload: RecordOccupancyRequest) {
    return this.http.post<OccupancyIntervalRecord>(
      `${this.baseUrl}/${encodeURIComponent(id)}/occupancy`,
      payload,
    );
  }

  // Đóng khoảng cư trú đang mở
  closeOccupancy(id: string, intervalId: string, occupiedToExclusive: string) {
    return this.http.patch<OccupancyIntervalRecord>(
      `${this.baseUrl}/${encodeURIComponent(id)}/occupancy/${encodeURIComponent(intervalId)}/close`,
      { occupiedToExclusive },
    );
  }

  // Danh sách kỳ hóa đơn của hợp đồng
  getBillingPeriods(id: string) {
    return this.http.get<BillingPeriodRecord[]>(
      `${this.baseUrl}/${encodeURIComponent(id)}/billing-periods`,
    );
  }

  // Xác nhận dữ liệu cư trú kỳ hóa đơn phục vụ Billing
  certifyBillingContext(id: string, periodNumber: number, payload: CertifyOccupancyRequest) {
    return this.http.post<OccupancyCertificationResponse>(
      `${this.baseUrl}/${encodeURIComponent(id)}/billing-context/${periodNumber}/certify`,
      payload,
    );
  }

  // Kích hoạt hợp đồng
  activateContract(id: string) {
    return this.http.post<RentalContract>(
      `${this.baseUrl}/${encodeURIComponent(id)}/activate`,
      {},
    );
  }

  // Checkout hợp đồng
  checkoutContract(id: string, payload: CheckoutRequest) {
    return this.http.post<CheckoutSettlement>(
      `${this.baseUrl}/${encodeURIComponent(id)}/checkout`,
      payload,
    );
  }

  // Xem kết quả quyết toán
  getSettlement(id: string) {
    return this.http.get<CheckoutSettlement>(
      `${this.baseUrl}/${encodeURIComponent(id)}/settlement`,
    );
  }
}
