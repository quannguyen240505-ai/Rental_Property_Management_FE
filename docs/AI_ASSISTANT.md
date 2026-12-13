# Trợ lý Rental

## Kiến trúc và phiên đăng nhập

`AppComponent` gắn widget trên các trang có phiên hợp lệ cho OWNER, STAFF, CUSTOMER và TENANT. Widget được ẩn ở các trang đăng nhập, đăng ký, quên mật khẩu và đặt lại mật khẩu. `AuthService` cấp định danh cục bộ cho mỗi lần đăng nhập. Shell gắn một instance `AiAssistantComponent` với định danh đó.

Component dùng signals để quản lý bản nháp, tin nhắn, trạng thái chờ và lỗi. Đóng panel giữ cuộc trò chuyện trong bộ nhớ của phiên. Tạo cuộc trò chuyện mới xóa nội dung và hủy request đang chờ. Đăng xuất, đổi tài khoản hoặc hết hạn phiên hủy instance và request phía trình duyệt. Với HTTP 401, `authInterceptor` kết thúc phiên và `AuthSessionCoordinatorService` chuyển về trang đăng nhập.

## API

`AiAssistantService` gửi JSON `{ "question": "..." }` qua `POST /api/ai/chat`. Interceptor hiện tại đính kèm Bearer User JWT. Mỗi câu hỏi đã trim được xử lý độc lập, tối đa 1.000 ký tự. Client đợi tối đa 45 giây, Gateway đợi tối đa 35 giây. Nút **Thử lại** gửi lại đúng câu hỏi vừa lỗi mà không thêm tin nhắn người dùng lần nữa.

Câu trả lời được hiển thị bằng văn bản giữ xuống dòng. Phần **Tài liệu tham khảo** liệt kê tiêu đề và tên tệp theo từng tài liệu truy xuất được.

## Chạy local

1. Dùng Backend có PR #40, baseline `a2b60b82cf111af308d3fbeb938c97cf79e7ad51` hoặc mới hơn. Khởi động Service Registry, Auth, Gateway ở cổng 8080, AI Service, embedding worker và Neo4j. Nạp bộ tài liệu, kiểm tra vector index đã `ONLINE` và cấu hình Gemini trên AI Service. [Hướng dẫn Backend Rental RAG](https://github.com/quannguyen240505-ai/Rental_Property_Management_System/blob/a2b60b82cf111af308d3fbeb938c97cf79e7ad51/docs/setup/RENTAL_RAG.md)
2. Cài dependency và khởi động Frontend từ thư mục gốc.

   ```powershell
   npm ci
   npm start
   ```

3. Mở `http://localhost:4200`. `proxy.conf.json` chuyển `/api` đến Gateway local.

## Checklist kiểm thử thủ công

- Mở trang tìm phòng và các trang xác thực khi chưa đăng nhập. Sau đó đăng nhập lần lượt với tài khoản kiểm thử OWNER, STAFF, CUSTOMER và TENANT, xác nhận mỗi role mở và gửi được câu hỏi.
- Mở trợ lý và kiểm tra tab Network chưa có request chat. Chọn câu gợi ý về phát hành hóa đơn, kiểm tra một POST qua Gateway, body chỉ có `question` và header Bearer do interceptor gắn. Kiểm tra câu trả lời và tài liệu `billing-and-payment.md`. Hỏi ngoài phạm vi bộ tài liệu và kiểm tra câu trả lời thiếu thông tin khi `sources` rỗng.
- Thử khoảng trắng, hơn 1.000 ký tự, Enter, Shift+Enter và gõ tiếng Việt bằng IME. Bấm gửi liên tiếp khi đang chờ và kiểm tra chỉ có một request chat. Thử lỗi mạng hoặc 429 trên môi trường kiểm thử, xác nhận chỉ nút **Thử lại** gửi lại và lịch sử chỉ có một tin nhắn cho câu hỏi đó.
- Đóng rồi mở panel, chuyển route và kiểm tra lịch sử được giữ. Khi đang chờ phản hồi, bắt đầu cuộc trò chuyện mới hoặc đăng xuất để kiểm tra request phía trình duyệt bị hủy. Đăng nhập tài khoản khác và kiểm tra cuộc trò chuyện mới. Dùng JWT hết hạn hoặc bị thu hồi để kiểm tra luồng về `/login?reason=expired`.
- Kiểm tra desktop và điện thoại với bàn phím mở. Dùng Tab và Escape để kiểm tra focus. Mở dialog của trang quản lý phòng hoặc khu trọ để kiểm tra dialog nằm trên widget, đồng thời xác nhận header, điều hướng và thông báo hoạt động.

## Giới hạn

- Trợ lý trả lời theo bộ tài liệu hiện tại. Dữ liệu tài chính, hợp đồng riêng tư và thông tin tài khoản của từng người dùng nằm ngoài phạm vi truy vấn.
- Danh sách nguồn là tài liệu được truy xuất để tạo câu trả lời. Người dùng cần đối chiếu tài liệu khi dùng câu trả lời cho quyết định nghiệp vụ.
- Backend còn kiểm tra giới hạn tokenizer, kể cả khi câu hỏi nằm trong 1.000 ký tự. Gemini có quota và dịch vụ có thể tạm thời không khả dụng.
