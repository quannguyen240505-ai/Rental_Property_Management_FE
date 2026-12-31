# Bàn giao kiểm thử tích hợp M304

## Git và phạm vi

Cả hai repository có working tree sạch trước khi chuẩn bị. Đã fetch và cập nhật `dev` bằng fast-forward, xác minh `HEAD` khớp `origin/dev`, rồi tạo branch `fix/quan/e2e-integration-polish`.

| Repository | Baseline |
| --- | --- |
| Backend | `04046c3824e7ab6a32a2e12f8edfb47daa94f784` |
| Frontend | `4fcac41dde1927fdfa620e432df74b39da1c8968` |

Dữ liệu hiện hữu của M304 được giữ nguyên. Các lần ghi kiểm thử dùng fixture trên MySQL cô lập. Giữ nguyên Notification, event producer, RabbitMQ, AI, Semantic Search, ảnh và gallery. Các feature flag cấp quyền TENANT, chỉnh sửa/hủy bản nháp và cấu hình scheduler giữ mặc định hiện tại. Chưa commit, push, merge hoặc tạo PR.

## Kết quả từng ca và cách Team Leader kiểm thử lại

`FIXED` ghi nhận thay đổi trong source có kiểm tra tự động phù hợp. `VERIFIED` ghi nhận chức năng hiện hữu đã được kiểm tra trong phạm vi nêu ở dòng tương ứng. Các bước thao tác dưới đây dành cho dữ liệu QA. Chưa thực hiện phiên E2E desktop liên dịch vụ bằng tài khoản QA thật. Lệnh mở Chrome headless để kiểm tra trang công khai đã bị kiểm duyệt tự động của môi trường chặn.

| Ca | Kết quả | Phát hiện và bước kiểm thử lại trên QA |
| --- | --- | --- |
| E2E-01 | FIXED | Payment lưu thời điểm khách xác nhận, nhưng DTO tra cứu phiếu bỏ trường đó. FE STAFF không được đọc lịch sử OWNER. Với phiếu tiền mặt, cho khách xác nhận, chủ trọ xác minh, rồi mở phiếu bằng STAFF sau F5, đổi phòng và đăng nhập lại. So sánh phiếu tiền mặt có/không có xác nhận, phiếu chuyển khoản và lỗi tải dữ liệu. |
| E2E-02 | BLOCKED | Link từ hợp đồng ACTIVE đến tài khoản chỉ xuất hiện khi bật flag FE. Test Auth dùng MySQL và Rental giả lập, đồng thời có test verifier, audience, scope, retry và thu hồi phiên. QA liên dịch vụ cần bật verifier ở Auth và Rental, cấu hình workload client của Auth với audience `rental-service` và scope `rental.tenant-role.verify`. Thử tài khoản đúng/sai hợp đồng, ACTIVE có/thiếu xác nhận kích hoạt và liên kết cư trú hợp lệ, retry sau timeout và đăng nhập lại. |
| E2E-03 | FIXED | FE từng chỉ kiểm tra đã xác nhận hay chưa. Rental đã có quy tắc ngày và ngoại lệ trả phòng sớm. GET kỳ hóa đơn dùng chung phép kiểm tra ngày với POST. Mở kỳ đang diễn ra, kỳ đã kết thúc và kỳ rút ngắn do trả phòng. Kiểm tra lý do khóa và ghi chú bắt buộc. |
| E2E-04 | VERIFIED | Đã chạy bộ test Rental và Payment trên MySQL cô lập. Khi kiểm thử UI, tạo hồ sơ đúng khách, áp dụng mỗi phiếu một lần, xác nhận phí và kích hoạt. Tải lại để đối chiếu ACTIVE, OCCUPIED, CONSUMED, tiền cọc và cư trú thực tế. |
| E2E-05 | FIXED | Mở hợp đồng từ lượt giữ đã duyệt của khách chưa có hồ sơ. Form mở sẵn và chọn tài khoản khi dữ liệu khớp. Tạo thành công thì hồ sơ được chọn và form thu gọn. Thử trường hợp hồ sơ đã tồn tại và hồ sơ trùng. |
| E2E-06 | FIXED | Bàn giao trả phòng dùng ngày nhập dd/MM/yyyy, tái sử dụng bộ phân tích ngày Rental. Ghi cư trú hiển thị placeholder định dạng chung. Kiểm tra ngày nhuận, ngày sai, ngày trước hợp đồng và payload ISO. |
| E2E-07 | FIXED | Tên phí và đơn vị được Việt hóa. Tải danh mục từ Pricing theo ngày bắt đầu hợp đồng, chọn phí và xem trước đơn giá. Xác nhận rồi đối chiếu phiên bản. Với lần xác nhận mới sau V18, API đọc hợp đồng trả tên phí, đơn giá, đơn vị và phiên bản chính sách đã lưu. Sau F5 và khi Property có chính sách mới, giao diện vẫn hiển thị snapshot. Hợp đồng cũ thiếu snapshot chỉ hiển thị các mã phí đã xác nhận. |
| E2E-08 | FIXED | Thanh tiến độ đọc trạng thái hợp đồng, phí và số cọc đã áp dụng. Thử bản nháp thiếu phí, thiếu cọc, sẵn sàng kích hoạt và hợp đồng đã ACTIVE. F5 rồi đối chiếu cùng dữ liệu BE. |
| E2E-09 | FIXED | Đổi nhãn số còn thiếu thành số cọc chưa áp dụng đủ và hướng dẫn áp dụng phiếu đủ điều kiện trước khi thu thêm. Kiểm tra trước/sau áp dụng phiếu và thao tác khi đã đủ cọc. Công thức số dư tiếp tục do Rental xác định. |
| E2E-10 | VERIFIED | Luồng cọc bổ sung hiện có vẫn yêu cầu khách xác nhận tiền mặt trước khi chủ trọ xác minh. Ghi nhận một khoản bổ sung trên bản nháp QA, mở biên nhận khách, xác nhận, tải lại trang OWNER và kiểm tra bước tiếp theo. |
| E2E-11 | FIXED | Hiển thị tên người thuê chính đã được xác minh, mã tài khoản và mã người cư trú trong mục thu gọn. Đã có khoảng cư trú chính đang mở thì form hướng dẫn kiểm tra khoảng đó. Thử người ở cùng và ca ghi trùng. |
| E2E-12 | FIXED | Đổi nhãn bàn giao khi trả phòng, giải thích ngày tính phí cuối, thêm nội dung xác nhận và đọc lại kết quả khi request trả phòng chưa rõ trạng thái. Thử hai lựa chọn sử dụng phòng và thao tác bấm liên tiếp bằng dữ liệu QA. |
| E2E-13 | FIXED | Trang công khai chỉ nhận phòng AVAILABLE đã công khai từ Property. Retry hiện gọi đúng thao tác tải danh sách. Kiểm tra nhãn sẵn sàng cho thuê, định dạng VND, phòng OCCUPIED vắng mặt, card/gallery và lượt giữ CONSUMED chỉ hiển thị hạn duyệt trong lịch sử. |
| E2E-14 | FIXED | Gỡ thông báo tải số dư khỏi thông báo thành công cố định. Bàn giao tiền và trả phòng đọc lại kết quả trên lỗi không xác định. Thử mất kết nối sau POST rồi tải dữ liệu, đổi ngữ cảnh và đối chiếu trước khi gửi lại. |
| E2E-15 | FIXED | STAFF có bộ lọc Cần xử lý, Hôm nay, Sắp tới, Quá giờ hẹn và ưu tiên lịch cần thao tác. Mở hai phiên STAFF cùng khu, tiếp nhận đồng thời, rồi kiểm tra cập nhật kết quả từ giờ bắt đầu và khách không đến từ giờ kết thúc. Dùng STAFF ngoài khu để kiểm tra scope. Tên khách có thể hiển thị qua lookup giới hạn phạm vi khi QA cấp workload credential; mã rút gọn vẫn dùng khi thiếu tên. |
| E2E-16 | FIXED | Tạo lượt giữ dùng lại ngữ cảnh lịch hoàn thành. Link phiếu truyền `holdId`, Payment xác thực lại phòng/khu/khách. Kiểm tra giữ lần hai, đổi phòng, hết hạn, hủy, APPROVED và CONSUMED sau F5. Link của các lượt đã đóng dẫn đến tra cứu. |
| E2E-17 | FIXED | Phiếu hiển thị riêng xác nhận khách, tình trạng bàn giao tiền mặt và xác minh chủ trọ. Lập phiếu tiền mặt và chuyển khoản từ lượt đủ điều kiện, thử trùng, đổi phòng/F5 và kiểm tra hướng dẫn bước tiếp theo. |
| E2E-18 | FIXED | Tìm theo mã phiếu/bàn giao, xem danh sách phiếu, tổng tiền chọn và trạng thái của cùng yêu cầu trong hai vai trò. Thử bàn giao trùng, STAFF khác tra cứu, OWNER bấm xác nhận và dữ liệu bị từ chối. Khi tiền chênh lệch, giữ trạng thái chờ đối soát. Luồng lưu số chênh lệch cần quyết định nghiệp vụ. |
| E2E-19 | FIXED | Form công tơ hiển thị chỉ số trước đó, nhận biết công tơ thay thế và kiểm tra thời điểm hoạt động, trùng thời điểm, số không hợp lệ. Kiểm tra cả tab chỉ số tháng và Hóa đơn. Với STAFF được phân công, ghi khoản thu và bàn giao tiền mặt. OWNER thực hiện xác minh theo phân quyền hiện hữu. |
| E2E-20 | FIXED | Rà soát các entry point Lịch xem, Phiếu thu, Bàn giao và Hóa đơn & điện nước. Kiểm tra sidebar theo vai trò, đường dẫn từ lịch sang phiếu và tra cứu bàn giao, bộ lọc, F5, loading, thông báo và desktop. Layout hiện tại và gallery được giữ nguyên. |

## API và các cơ chế bảo vệ

- `GET /api/deposit-receipts?holdId=…` trả thêm `customerConfirmedAt` và `cashHandoverStatus` khi phiếu tiền mặt thuộc quy trình bàn giao STAFF. Thời điểm xác nhận lấy từ cột hiện hữu. `null` cho biết chưa lưu xác nhận. Không có trường trong response cũ cho biết chưa có dữ liệu từ API. `cashHandoverStatus` đọc từ bản ghi bàn giao hiện có.
- Các mục trong API bàn giao tiền mặt có thêm `receiptCode`. Các UUID và tổng tiền phía máy chủ giữ nguyên.
- `GET /api/contracts/{contractId}/billing-periods` có thêm `certificationDateBlock`. Mã ngày bị chặn gồm `PERIOD_NOT_ENDED`, `NO_BILLABLE_DAYS`, `INVALID_PERIOD_DATES`. POST vẫn xác minh đầy đủ lịch sử cư trú, quyền và điều kiện nghiệp vụ.
- Các trường bổ sung giữ khả năng đọc response bằng client cũ. Phân quyền hiện có cho OWNER, STAFF, CUSTOMER và TENANT, khóa giao dịch, chống trùng, điều kiện xác minh tài chính và audit tiếp tục do BE thực thi. Branch không thêm migration hoặc thực hiện giao dịch PayOS thật.

## File thay đổi

| Repository | File | Mục đích |
| --- | --- | --- |
| BE Payment | `DepositReceiptResponse.java`, `DepositReceipt.java`, `DepositReceiptRepository.java`, `DepositReceiptService.java` | Giữ và trả bằng chứng xác nhận khách, đọc trạng thái bàn giao trong phạm vi tra cứu phiếu. |
| BE Payment | `CashHandoverRepository.java`, `ContractDepositTopupService.java`, `DepositReceiptMySqlIT.java` | Bổ sung mã phiếu, hoàn chỉnh mapping biên nhận bổ sung và kiểm tra vòng đời bàn giao/xác nhận. |
| BE Rental | `BillingPeriodResponse.java`, `BillingPeriodQueryService.java`, `OccupancyCertificationService.java`, `BillingPeriodQueryServiceTest.java` | Dùng quy tắc ngày hiện có để báo điều kiện khóa kỳ và kiểm tra ca kỳ chưa kết thúc. |
| FE Staff | `viewing-management.component.{ts,html,spec.ts}`, `cash-reconciliation.component.{ts,spec.ts}`, `room-meters.component.{ts,html}`, `billing.component.ts` | Ưu tiên lịch cần xử lý, giữ ngữ cảnh tới phiếu, tra cứu/tổng bàn giao và kiểm tra công tơ. |
| FE Payment | `deposit-receipts.component.{ts,html}`, `deposit-receipts.presentation.ts`, `deposit-receipts-workflow.spec.ts`, `payment.service.ts`, `contract-deposit-topup.component.ts` | Dùng thông tin Payment, thêm chỉ dẫn nghiệp vụ và hồi quy xác nhận tiền mặt. |
| FE Rental và tài khoản | `contract-create.{ts,html}`, `contract-detail.{ts,html,spec.ts}`, `rental.model.ts`, `user-management.component.ts`, `public-rooms.component.ts` | Hoàn thiện hồ sơ, tiến độ, cư trú, giá, trả phòng, nhãn phòng và liên kết cấp quyền qua màn hiện hữu. |

## Kiểm thử ở lượt bàn giao đầu tiên

| Phạm vi | PASS | FAIL | SKIP | Môi trường |
| --- | ---: | ---: | ---: | --- |
| FE toàn bộ | 906 | 0 | 0 | Angular/Vitest, jsdom và HTTP mock |
| Payment unit | 184 | 0 | 0 | Maven verify |
| Payment giữ phòng và cọc bổ sung | 21 | 0 | 0 | MySQL cô lập |
| Payment online, mapping và webhook | 2 | 1 | 0 | MySQL cô lập, dữ liệu giả lập |
| Property unit | 299 | 0 | 0 | Maven verify |
| Property tích hợp | 80 | 0 | 0 | MySQL cô lập, gallery dùng schema riêng |
| Rental unit | 545 | 0 | 0 | Maven verify |
| Rental tích hợp | 154 | 0 | 0 | MySQL cô lập |
| Billing unit | 214 | 0 | 0 | Maven verify |
| Billing tích hợp | 160 | 0 | 0 | MySQL cô lập |
| Auth cấp quyền và workload | 85 | 0 | 0 | Maven, tích hợp Auth dùng MySQL và Rental giả lập |

FE qua TypeScript cho app và test, cùng build production. Build còn hai cảnh báo Angular hiện hữu ở gallery và một cảnh báo CommonJS của qrcode.

`PayOSWebhookMySqlIT` dừng ở khâu tạo fixture `upgradeV7`, dòng 112, với kết quả mong đợi 2 và thực tế 3. Đã tái hiện cùng lỗi trên baseline `dev` trong schema khác mới tạo. Hai suite online và mapping chạy qua trong các schema riêng.

## Kết quả bổ sung theo yêu cầu Team Leader

### Phát hiện về đơn giá trước khi có V18

Rental lưu mã phí, trạng thái, phiên bản xác nhận, fingerprint, thời điểm và người xác nhận qua `V13__contract_applicable_fees.sql`. Snapshot kỳ hóa đơn V14 chỉ sao chép mã phí, trạng thái, phiên bản và fingerprint. `ApplicableFeesPricingService.confirm` dùng ID và phiên bản chính sách để xác minh mức giá lúc xác nhận, rồi chỉ lưu bộ mã phí trên hợp đồng. Fingerprint được tính từ mã phí, nên hai chính sách có đơn giá khác nhau vẫn có thể cho cùng fingerprint. Đơn giá trên dòng hóa đơn cũng không xác định được chính sách tại thời điểm xác nhận hợp đồng.

Sau F5, FE hiển thị các mã phí đã xác nhận và giải thích vì sao thiếu đơn giá. Khi vừa xác nhận thành công, FE có thể hiển thị chi tiết từ chính phản hồi xác nhận khớp hợp đồng và phiên bản. Regression test nạp lại hợp đồng, đưa vào bảng giá thay đổi có cùng fingerprint và kiểm tra bảng giá đó không xuất hiện dưới dạng dữ liệu đã xác nhận.

Đề xuất để Team Leader quyết định trước khi triển khai là lưu snapshot bất biến ngay trong giao dịch xác nhận, gồm ID và phiên bản chính sách, tiền tệ, mã và tên phí, đơn vị, đơn giá. Sau đó mới bổ sung trường vào GET hợp đồng. Hồ sơ lịch sử thiếu bằng chứng giữ trạng thái chưa có dữ liệu đơn giá. Ở lượt rà soát đó, phần lưu đơn giá vẫn chờ Team Leader duyệt. Kết quả sau khi được duyệt nằm ở mục Snapshot đơn giá đã xác nhận.

### Tên khách trong phạm vi STAFF — FIXED, cần cấp credential triển khai

- Property trả thêm `customerName` tùy chọn trên các GET quản lý lịch xem và đọc lượt giữ của STAFF, sau khi truy vấn theo khu được phân công hoặc kiểm tra assignment cho từng đường dẫn trực tiếp. OWNER, CUSTOMER và TENANT tiếp tục dùng hợp đồng API cũ. Không thay đổi API danh sách tài khoản. FE dùng tên trên danh sách, tìm kiếm, hộp thoại giữ phòng và phiếu cọc. Phiếu cọc đối chiếu ID lượt giữ, khu, phòng và khách trước khi hiển thị tên.
- Auth có projection nội bộ chỉ gồm ID và họ tên của CUSTOMER/TENANT, tối đa 100 ID mỗi lượt. Endpoint nhận duy nhất workload client `property-customer-names`, audience `auth-service`, scope `auth.customer-names.read`. Property chỉ gửi ID lấy từ các bản ghi đã được cấp quyền. Tên thiếu, cấu hình chưa có, Auth lỗi hoặc response chứa ID ngoài yêu cầu sẽ trả về mã tham chiếu trên FE. Không lưu cache tên qua phiên.
- Đăng ký client trong cấu hình triển khai Auth dưới `app.workload.clients.property-customer-names` với `enabled` cho riêng credential, `audience=auth-service`, `scopes=[auth.customer-names.read]` và `secret-hash` theo quy ước workload. Cấp bản rõ qua secret store thành `WORKLOAD_PROPERTY_CUSTOMER_NAMES_CLIENT_SECRET` cho Property. Cấu hình `WORKLOAD_PROPERTY_CUSTOMER_NAMES_AUTH_BASE_URL` tới Auth nội bộ khi không dùng loopback mặc định. Các feature flag hiện có giữ nguyên. Chưa cấp credential cho môi trường đang chạy.
- Kiểm tra QA bằng hai STAFF khác khu và một STAFF chưa được phân công. Đối chiếu GET trực tiếp `/api/viewings/{id}`, `/api/viewings/manage`, `/api/room-holds/{id}` và `/api/room-holds?propertyId=…`. Ngoài phạm vi phải nhận 403 trước khi tra tên. Dùng CUSTOMER đọc lịch/lượt giữ của mình để kiểm tra trường tên bổ sung vắng mặt. Kiểm tra đổi phiên trước khi GET cũ hoàn tất.

### PayOSWebhookMySqlIT — FIXED

Fixture nạp schema đến V7. Sau đó `Flyway.migrate()` ở dòng 112 chạy đến bản mới nhất và trả ba migration. V8 tạo inbox, hàng chờ truy vấn, outbox và bảng đối soát. V9 bổ sung bảng bằng chứng quyết toán. V10 bổ sung xác nhận tiền mặt cho cọc bổ sung. Ba migration là đúng khi chạy tới V10. Fixture cũ đang kiểm tra riêng bước nâng cấp V7 → V9.

Test mới đặt đích V9 và kiểm tra đúng danh sách V8, V9, dữ liệu tài chính trước/sau giống nhau và inbox/outbox chưa có giao dịch tự phát. Sau đó test đưa schema lên bản mới nhất, kiểm tra lại lịch sử và chạy 11 ca webhook bằng provider giả lập localhost. Migration, webhook sản phẩm và dữ liệu M304 giữ nguyên.

### Tự review diff tích lũy

- Kiểm tra giới hạn role và assignment ở điểm đọc, trường DTO bổ sung tương thích với client cũ, query tra tên không lấy email, số điện thoại hay vai trò. Kiểm tra riêng credential không được thay bằng token người dùng hoặc service key cũ.
- Bổ sung hủy request của màn lịch khi đổi phiên, bỏ response chi tiết hợp đồng/bàn giao lỗi thời hoặc sai ID và kiểm tra ngữ cảnh trước khi dùng tên trên phiếu. Khi xác nhận phí trả lỗi không rõ kết quả, FE đọc lại hợp đồng trước thao tác tiếp theo.
- Đặt timeout cho màn bàn giao tiền. Nếu POST chưa rõ kết quả, đọc lại trạng thái và xóa lựa chọn trước khi mở lại thao tác. Regression test kiểm tra không phát sinh POST thứ hai. Payment chỉ hiển thị đã đối soát từ trạng thái có thẩm quyền. Nếu liên kết bàn giao không khớp khu hoặc người thu, hiển thị chưa rõ trạng thái.
- Kiểm tra các thay đổi trước đó ở lịch xem và giữ phòng, lập phiếu và cọc bổ sung, công tơ và hóa đơn, xác nhận cư trú và ngày trả phòng. Các điều kiện ghi nghiệp vụ, transaction, chống trùng và sổ tài chính tiếp tục do BE kiểm tra.

### Kết quả kiểm thử bổ sung

| Phạm vi | PASS | FAIL | SKIP |
| --- | ---: | ---: | ---: |
| FE Angular/Vitest, 87 file | 912 | 0 | 0 |
| Auth verify trên MySQL cô lập và workload HTTP test | 184 | 0 | 1 |
| Property unit và HTTP kiểm tra phân công | 303 | 0 | 0 |
| Property tích hợp trên MySQL cô lập | 75 | 0 | 0 |
| Payment verify | 184 | 0 | 0 |
| Payment giữ phòng và cọc bổ sung trên MySQL cô lập | 21 | 0 | 0 |
| Payment webhook trên MySQL schema mới, provider giả lập | 11 | 0 | 0 |

TypeScript ở cả cấu hình app và test, cùng build production, đều qua. Auth bỏ qua `AccountVersionUpgradeIntegrationTest` vì chỉ chạy ở GitHub Actions. Property Gallery có 5 ca qua ở lượt trước với schema dành riêng, không chạy lại trong lượt này. Chưa chạy UI desktop liên dịch vụ với workload credential triển khai thật.

Các file BE bổ sung tập trung ở `InternalCustomerNamesController.java`, `CustomerDisplayName.java`, `UserRepository.java`, `InternalWorkloadSecurityConfig.java`, `AuthCustomerNames.java`, các controller/DTO lịch xem và lượt giữ, cùng fixture `PayOSWebhookMySqlIT.java`. Các file FE bổ sung tập trung ở lịch xem, model lịch/lượt giữ, phiếu thu, màn bàn giao và chi tiết hợp đồng. Các bộ test đi kèm bao phủ phạm vi assignment, chuyển phiên, định danh response, chính sách giá thay đổi sau F5 và timeout.


## Snapshot đơn giá đã xác nhận — FIXED

Team Leader đã duyệt bổ sung migration. Rental `V18__store_confirmed_applicable_fees_pricing_snapshot.sql` thêm cột JSON nullable trên `rental_contracts`. V13 vẫn là nguồn cho mã phí chuẩn hóa, trạng thái, người xác nhận, thời điểm xác nhận, phiên bản xác nhận và fingerprint. V14 tiếp tục phục vụ kỳ hóa đơn với cấu trúc cũ.

- Giao dịch xác nhận đang khóa dòng hợp đồng. Sau khi kiểm tra ID và phiên bản chính sách với Property, Rental lưu cùng lần xác nhận một bản sao gồm khu trọ, tiền tệ, ID và phiên bản chính sách, thời gian hiệu lực, mã và mô tả phí, đơn vị, đơn giá đã chọn. Ứng dụng và CHECK của V18 buộc các mã trong snapshot khớp danh sách trên hợp đồng. Thuật toán fingerprint và phiên bản xác nhận giữ nguyên.
- Một lần xác nhận đã hoàn tất chỉ có thể trả lại snapshot tương ứng với chính sách đã lưu. Thử xác nhận cùng bộ mã nhưng với chính sách mới bị từ chối. Đối với hợp đồng đã xác nhận mà thiếu snapshot, GET vẫn trả mã phí cũ. Preview hoặc confirm lại trả xung đột, không lấy bảng giá hiện hành để bổ sung đơn giá lịch sử.
- `GET /api/contracts/{id}` và `GET /api/contracts` trả thêm `applicableFeesPricingSnapshot` khi có dữ liệu. Phản hồi xác nhận trả cùng trường để FE hiển thị ngay. Trường mới lưu và truyền `unitPrice` dưới dạng chuỗi số nguyên VND để giữ chính xác tới giới hạn Long. FE hiển thị bằng BigInt, dùng tên phí, đơn vị và định dạng tiền tiếng Việt. Trường `policy` hiện có của API preview/confirm giữ nguyên format cho client cũ.
- FE đọc snapshot từ chính hợp đồng sau F5, đăng nhập lại hoặc đối chiếu sau timeout. Hợp đồng cũ chỉ hiện mã phí và ghi rõ chi tiết đơn giá lịch sử chưa được lưu. Migration không backfill hoặc ghi đè hợp đồng và dòng tiền hiện hữu. Điều kiện kích hoạt, phép tính hóa đơn và cấu trúc dữ liệu của Billing giữ nguyên.

### Kiểm thử trọng tâm

| Phạm vi | PASS | FAIL | SKIP |
| --- | ---: | ---: | ---: |
| Rental fee confirmation, pricing validator, DTO và quyền API | 79 | 0 | 0 |
| Rental tích hợp migration và API trên MySQL riêng | 3 | 0 | 0 |
| FE chi tiết hợp đồng, Rental API và định dạng VND | 55 | 0 | 0 |

Đã chạy nâng cấp V17 → V18 trên schema MySQL cô lập có hợp đồng ACTIVE và dòng cọc được tạo trước V18. Test API xác minh snapshot giữ đúng giá khi Property đổi chính sách, sau khi dùng phiên mới, khi phát lại xác nhận và khi danh sách phí rỗng. Hợp đồng cũ giữ nguyên mã phí, tiền thuê và cọc. Ca đơn giá lớn kiểm tra giá trị chính xác ở giới hạn Long. TypeScript app/spec và build production đã qua. Build giữ các cảnh báo gallery và qrcode từ trước.

Các file trọng tâm là `V18__store_confirmed_applicable_fees_pricing_snapshot.sql`, `ApplicableFeesPricingSnapshot.java`, `RentalContract.java`, `ApplicableFeesPricingService.java`, `RentalContractResponse.java`, `ApplicableFeesPricingSnapshotIT.java`, `rental.model.ts`, `contract-detail.{ts,html,spec.ts}` và `vnd-money.directive.ts`.

V18 mới chạy trong QA cô lập. Khi kiểm thử bản triển khai, xác nhận phí trên một hợp đồng QA mới, đổi bảng giá Property rồi F5 và đăng nhập lại để so sánh chính sách, đơn giá và đơn vị đã lưu. Kiểm tra thêm một hợp đồng cũ thiếu snapshot. Các lịch sử thiếu dữ liệu vẫn chỉ hiển thị phần đã lưu.


## Backlog gửi Team Leader

- **Provisioning tên khách cho STAFF.** Cấp workload credential riêng ở QA theo cấu hình trên và kiểm thử luồng trực tiếp với hai khu được phân công khác nhau.
- **Chênh lệch tiền mặt.** Payment hiện có trạng thái từ chối và xác nhận đã nhận đủ. Muốn lưu số thực nhận, lý do chênh lệch và lịch sử quyết định cần chốt trách nhiệm, API và audit với Team Leader. Giao diện chỉ ghi đã đối soát khi BE trả `RECEIVED`.
- **Hợp đồng đã xác nhận trước V18.** Các bản ghi thiếu snapshot giữ danh sách mã phí và thông báo thiếu đơn giá lịch sử. Không có backfill từ bảng giá Property.
- **Kiểm thử UI liên dịch vụ.** Team Leader kiểm thử E2E-01–20 theo bảng trên trong QA có tài khoản được phân công, đặc biệt luồng cấp TENANT có workload credentials thật, đổi phiên và đối chiếu STAFF/OWNER.

## Kiểm tra working tree

`git status --short --branch` trên cả hai repo hiển thị branch bàn giao, với các thay đổi local chưa stage. FE có thêm file báo cáo này ở trạng thái untracked.

`git diff --stat` trên source tracked ghi nhận 26 file FE với 893 dòng thêm và 159 dòng xóa, 25 file BE với 396 dòng thêm và 108 dòng xóa. Ngoài thống kê tracked có báo cáo này và 8 file BE mới. `git diff --check` sạch trên cả hai repo.
