# Trợ lý Rental

## Kiến trúc và phiên đăng nhập

`AppComponent` gắn widget trên các trang có phiên hợp lệ cho OWNER, STAFF, CUSTOMER và TENANT. Widget được ẩn ở các trang đăng nhập, đăng ký, quên mật khẩu và đặt lại mật khẩu. `AuthService` cấp định danh cục bộ cho mỗi lần đăng nhập. Shell gắn một instance `AiAssistantComponent` với định danh đó.

Component dùng signals để quản lý bản nháp, tin nhắn, trạng thái chờ và lỗi. Đóng panel giữ cuộc trò chuyện trong bộ nhớ của phiên. Tạo cuộc trò chuyện mới xóa nội dung và hủy request đang chờ. Đăng xuất, đổi tài khoản hoặc hết hạn phiên hủy instance và request phía trình duyệt. Với HTTP 401, `authInterceptor` kết thúc phiên và `AuthSessionCoordinatorService` chuyển về trang đăng nhập.

## API

`AiAssistantService` gửi JSON `{ "question": "..." }` qua `POST /api/ai/chat`. Interceptor hiện tại đính kèm Bearer User JWT. Mỗi câu hỏi đã trim được xử lý độc lập, tối đa 1.000 ký tự. Client đợi tối đa 45 giây, Gateway đợi tối đa 35 giây. Nút **Thử lại** gửi lại đúng câu hỏi vừa lỗi mà không thêm tin nhắn người dùng lần nữa.

Trợ lý hiển thị câu trả lời và đoạn trích bằng Markdown qua cơ chế làm sạch HTML của Angular. HTML thô, liên kết và hình ảnh trong nội dung AI được hiển thị dưới dạng văn bản. Câu hỏi của người dùng luôn là văn bản thuần.

**Tài liệu tham khảo** thu gọn mặc định và nhóm các đoạn theo tên tệp. **Xem trước đoạn trích** hiển thị nội dung từng đoạn đã đưa vào câu trả lời. **Tải tệp gốc (.md)** gọi `GET /api/ai/documents?name=...` về Gateway với cùng xác thực, rồi lưu toàn bộ tệp. Có thể bấm tải lại khi có lỗi.

## Chạy local

1. Dùng backend từ nhánh `feature/quan/rag-assistant` với hỗ trợ `sources[].content` và tải tài liệu. Khởi động Service Registry, Auth, Gateway ở cổng 8080, AI Service, embedding worker và Neo4j. Nạp bộ tài liệu, kiểm tra vector index đã `ONLINE` và cấu hình Gemini trên AI Service. Các lệnh nằm trong `docs/setup/RENTAL_RAG.md` ở repository backend.
2. Cài dependency và khởi động Frontend từ thư mục gốc.

   ```powershell
   npm ci
   npm start
   ```

3. Mở `http://localhost:4200`. `proxy.conf.json` chuyển `/api` đến Gateway local.

## Checklist kiểm thử thủ công

- Mở trang tìm phòng và các trang xác thực khi chưa đăng nhập. Sau đó đăng nhập lần lượt với tài khoản kiểm thử OWNER, STAFF, CUSTOMER và TENANT. Kiểm tra từng vai trò thấy đúng nhóm câu hỏi gợi ý.
- Dùng tài khoản CUSTOMER và chọn câu hỏi phí Wi-Fi. Kiểm tra một POST qua Gateway, body chỉ có `question` và header Bearer do interceptor gắn. Câu trả lời cần nêu mức demo theo kỳ thuê. Mở tài liệu `pricing-and-fees.md`, xem từng đoạn đã truy xuất và tải tệp gốc để đọc toàn bộ. Kiểm tra nút báo trạng thái trong lúc tải và có thể bấm lại khi gặp lỗi.
- Hỏi ngoài phạm vi bộ tài liệu và kiểm tra câu trả lời thiếu thông tin khi `sources` rỗng.
- Thử khoảng trắng, hơn 1.000 ký tự, Enter, Shift+Enter và gõ tiếng Việt bằng IME. Bấm gửi liên tiếp khi đang chờ và kiểm tra chỉ có một request chat. Thử lỗi mạng hoặc 429 trên môi trường kiểm thử, xác nhận chỉ nút **Thử lại** gửi lại và lịch sử chỉ có một tin nhắn cho câu hỏi đó.
- Đóng rồi mở panel, chuyển route và kiểm tra lịch sử được giữ. Khi đang chờ phản hồi, bắt đầu cuộc trò chuyện mới hoặc đăng xuất để kiểm tra request phía trình duyệt bị hủy. Đăng nhập tài khoản khác và kiểm tra cuộc trò chuyện mới. Dùng JWT hết hạn hoặc bị thu hồi để kiểm tra luồng về `/login?reason=expired`.
- Kiểm tra desktop và điện thoại với bàn phím mở. Dùng Tab và Escape để kiểm tra focus. Mở dialog của trang quản lý phòng hoặc khu trọ để kiểm tra dialog nằm trên widget, đồng thời xác nhận header, điều hướng và thông báo hoạt động.

## Giới hạn

- Trợ lý trả lời theo bộ tài liệu hiện tại. Dữ liệu tài chính, hợp đồng riêng tư và thông tin tài khoản của từng người dùng nằm ngoài phạm vi truy vấn.
- Danh sách nguồn là tài liệu được truy xuất để tạo câu trả lời. Người dùng cần đối chiếu tài liệu khi dùng câu trả lời cho quyết định nghiệp vụ.
- Backend còn kiểm tra giới hạn tokenizer, kể cả khi câu hỏi nằm trong 1.000 ký tự. Gemini có quota và dịch vụ có thể tạm thời không khả dụng.
