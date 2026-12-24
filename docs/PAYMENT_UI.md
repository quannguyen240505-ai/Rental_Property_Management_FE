# Phiếu thu cọc

Route: `/payments/deposit-receipts`. Menu **Phiếu thu cọc** có trên header và menu tài khoản cho OWNER/STAFF.
Dùng AuthService và authInterceptor hiện có; không nhập token thủ công.

## Chạy local

```powershell
npm ci
npx ng serve --proxy-config proxy.payment-local.json --port 4200
```

Đăng nhập OWNER tại http://localhost:4200/login, chọn Phiếu thu cọc.
Auth chạy 8081, Payment 8089, Property 8082. Payment cần trỏ PROPERTY_BASE_URL=http://localhost:8082
và cùng AUTH_INTERNAL_SERVICE_KEY với Auth. Property cũng phải xác thực qua cùng Auth.
Proxy local đưa Auth trực tiếp 8081 và Payment trực tiếp 8089; các API khác vẫn đi Gateway 8080.
Notification/Gateway có thể cần chạy để các chức năng header khác hoạt động.
`npm start` vẫn giữ cấu hình Gateway mặc định; khi dùng cấu hình đó Gateway cần bổ sung
`/api/deposit-receipts,/api/deposit-receipts/**` trỏ PAYMENT-SERVICE.

## Backend cần có

Nhánh BE `feature/quoc/deposit-receipts` phải chứa bản OWNER verification đã test trên máy Quốc
(57 tests PASS), không chỉ bản tạo phiếu ban đầu của PR #26.

- POST `/api/deposit-receipts`: OWNER/STAFF tạo phiếu bằng holdId, amount, paymentMethod, evidenceUrl.
- GET `/api/deposit-receipts/{receiptId}/rental-eligibility`: đọc phiếu và điều kiện hiện tại.
- POST `/api/deposit-receipts/{receiptId}/verify`: OWNER xác minh, body `{}`.

Backend kiểm tra quyền thực tế; FE chỉ hỗ trợ điều hướng/ẩn nút.
Không gửi customerId/propertyId/collectedBy từ form; Backend lấy từ Hold và JWT.

## Demo

1. Đăng nhập OWNER bằng tài khoản Auth đang dùng cho Property.
2. Nhập Hold ID hợp lệ, số tiền nguyên dương, phương thức, tùy chọn chứng từ. Bấm Tạo phiếu thu.
3. Receipt ID được tự điền. Bấm Kiểm tra cho Rental: REPORTED, verified=false, eligible=false.
4. Bấm OWNER xác minh phiếu; xem mã phiếu và số tiền tải từ Backend, xác nhận thực nhận tiền.
5. Bấm Kiểm tra cho Rental: OWNER_VERIFIED, verified=true; eligible=true nếu Hold còn hợp lệ.
6. STAFF có thể tạo/tra cứu theo phạm vi phân công, không có nút xác minh.

Không có API list phiếu/Hold trên contract Payment đang dùng, nên chưa có danh sách chọn Hold hay danh sách phiếu.
Có thể truyền `?holdId=UUID` hoặc `?receiptId=UUID` khi liên kết từ màn hình Property/Rental.
Không tự liên kết receipt với hợp đồng; Rental chịu trách nhiệm đối chiếu dữ liệu và unique receiptId.

## SOA-13C.3 — Thanh toán online hóa đơn TENANT

Màn `/tenant/invoices` dùng POST và GET `/api/payments/transactions` theo Payment Foundation. Số tiền gửi bằng toàn bộ dư nợ từ Billing. Khóa idempotency và mã giao dịch được lưu theo hóa đơn trong session của tab. Khi quay lại màn trong cùng tab, UI kiểm tra giao dịch đã biết bằng GET. Nếu POST chưa trả mã giao dịch, thao tác kiểm tra lại gửi cùng payload và khóa. URL trở về chỉ điều hướng đến màn hóa đơn. UI dùng trạng thái từ API để xác nhận kết quả.

UI kiểm tra tối đa 20 lượt mỗi lần, cách nhau 3 giây khi request trước đã xong. Rời hóa đơn hoặc rời màn sẽ hủy polling. Chỉ khi API báo `SUCCESS` và `billingApplied=true`, UI tải lại hóa đơn, số dư và lịch sử từ Backend.

SOA-13C.5 render qrPayload từ API trong trình duyệt bằng qrcode 1.5.4. QR chỉ hiện khi giao dịch PENDING, hóa đơn còn đủ điều kiện và số tiền vẫn khớp dư nợ. Khi payload mất hiệu lực hoặc giao dịch đổi trạng thái, UI ẩn QR và bỏ kết quả render đến muộn. Nếu render thất bại, người thuê vẫn có thể mở link checkout HTTPS đã trả về. Payload được xử lý cục bộ trong trình duyệt.

Angular test thay renderer bằng InjectionToken và kiểm tra kết quả mà không cần Canvas native. Smoke cục bộ dùng thư viện thật với payload tổng hợp. Checkout thật vẫn do Backend khóa. Chrome E2E và giao dịch thật thuộc nghiệm thu sau.
