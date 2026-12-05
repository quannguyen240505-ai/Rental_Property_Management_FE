# SOA-SEC.1 — Frontend dependency security audit

## Baseline và kết quả

Baseline trước QR Renderer là `bde7c27262e6a729b606cf9dc01bf99ae1e461ad`. Bản được kiểm tra là `70f30cd828753cb743a2435aaecbda926e82cdae`.

| Nguồn | Full audit | Production audit |
| --- | --- | --- |
| PowerShell do người dùng cung cấp | 24 findings gồm 17 Moderate, 3 High, 4 Critical | 0 findings với `npm audit --omit=dev` |
| Baseline kiểm tra trong workspace | Blocked bởi EACCES | Blocked bởi EACCES |
| Bản hiện tại kiểm tra trong workspace | Blocked bởi EACCES | Blocked bởi EACCES |

So sánh trực tiếp lockfile cho thấy cả 10 package được báo có cùng phiên bản, vị trí cài và cờ `dev` trước và sau QR Renderer. Tất cả đều là dependency gián tiếp của tooling. QR Renderer thêm `qrcode@1.5.4` vào dependencies và `@types/qrcode@1.5.6` vào devDependencies. Không có phiên bản package đã tồn tại nào đổi trong lockfile. Kết quả cấu trúc này không thay thế audit JSON để tính chênh lệch toàn bộ findings hoặc gán từng finding cho một GHSA.

## Dependency và phương án nâng cấp

Bảng ghi các bản vá tìm được cho advisory đại diện. Cần đối chiếu lại toàn bộ advisory ID trong audit JSON khi registry truy cập được.

| Package đã khóa | Đường dependency dev | Đánh giá |
| --- | --- | --- |
| `cross-spawn@7.0.6` | Angular CLI → MCP SDK → `^7.0.5` | `7.1.0` vá CVE-2026-137199 (Critical) và CVE-2026-137198 (High). PowerShell vẫn báo dải `7.0.0–7.1.0`, phù hợp với CVE-2026-137197 (High) ảnh hưởng `>=7.0.0, <7.1.1`. `7.1.1` là ngưỡng vá cho advisory này và nằm trong range của parent. Đây là ứng viên kiểm chứng, chưa có kết luận audit tổng thể. [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) · [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f) |
| `tinypool@1.1.1` | Vitest 3.2.7 → `^1.1.1` | Hai Critical cần ít nhất `2.1.2` để bao phủ cả hai advisory. Cần nâng tooling hỗ trợ range mới và kiểm tra worker pool. [GHSA-5gmw-xhrv-c9v3](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3) · [GHSA-85c8-ppgw-ccpr](https://github.com/advisories/GHSA-85c8-ppgw-ccpr) |
| `websocket-driver@0.7.5` | Angular build tooling → webpack-dev-server → SockJS / faye-websocket | Bản `0.8.2` xử lý High được đối chiếu và nằm ngoài `^0.7.4` của SockJS. Cần bản phát hành parent hỗ trợ range mới và kiểm thử WebSocket. [GHSA-j7r2-xppq-m353](https://github.com/advisories/GHSA-j7r2-xppq-m353) |
| `http-proxy-middleware@3.0.7`, `2.0.12` | Angular builder pin `3.0.7`. webpack-dev-server dùng nhánh `2.x` | `3.0.11` bao phủ High và Moderate đã đối chiếu. `2.0.12` đã đạt ngưỡng vá của hai advisory này. Bản sao nhánh 3 cần builder cập nhật pin hoặc diff tương thích được kiểm chứng riêng. [CVE-2026-140102](https://advisories.gitlab.com/npm/http-proxy-middleware/CVE-2026-140102/) · [CVE-2026-140103](https://advisories.gitlab.com/npm/http-proxy-middleware/CVE-2026-140103/) |
| `tar@7.5.23` | Angular CLI → pacote / node-gyp → `7.x` | Một nhóm High cần `8.0.0`, ngoài range của hai parent. Nâng tooling có hỗ trợ tar 8 và kiểm thử clean install / xử lý artifact trước. [GHSA-4pf9-5fpx-xmr6](https://github.com/advisories/GHSA-4pf9-5fpx-xmr6) · [GHSA-72fp-85cc-g945](https://github.com/advisories/GHSA-72fp-85cc-g945) |
| `@vitest/mocker@3.2.7` | Vitest 3.2.7 pin cùng phiên bản | Nhánh Vitest 4 cần ít nhất `4.1.12` cho hai Moderate đã đối chiếu. Angular builder hiện khai báo peer Vitest 3. Cần kế hoạch nâng runner và builder có peer range phù hợp. [GHSA-82fw-gwwq-j7x9](https://github.com/advisories/GHSA-82fw-gwwq-j7x9) · [GHSA-qxg6-89mg-rqv8](https://github.com/advisories/GHSA-qxg6-89mg-rqv8) |
| `glob@13.0.7` | Angular CLI → pacote → cacache / @npmcli/package-json | Advisory Moderate đối chiếu có bản vá `14.0.6`, ngoài range `^13.0.0`. Cần nâng parent. [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) |
| `minimatch@10.2.6` | glob / ignore-walk / @tufjs/models → nhánh 10 | Bản vá `11.0.1` cho Moderate được đối chiếu nằm ngoài range nhánh 10. Khi lên 11, đối chiếu thêm advisory cache và dùng patch phù hợp. [GHSA-g3hv-75wg-m249](https://github.com/isaacs/minimatch/security/advisories/GHSA-g3hv-75wg-m249) · [GHSA-hqmv-qgp3-jx75](https://github.com/advisories/GHSA-hqmv-qgp3-jx75) |
| `terser@5.43.1`, `5.51.4` | Angular builder pin `5.43.1`. minimizer-webpack-plugin kéo `5.51.4` | Moderate đã đối chiếu được vá ở `5.51.3`. Bản sao `5.51.4` đã qua ngưỡng. Bản Angular pin cần parent cập nhật và kiểm tra production sourcemap. [GHSA-6jpm-p5cq-9q44](https://github.com/advisories/GHSA-6jpm-p5cq-9q44) |
| `uuid@8.3.2` | webpack-dev-server → SockJS → `^8.3.2` | Moderate đã đối chiếu có bản vá `11.1.1` trên nhánh 11, ngoài range SockJS. Cần cập nhật chuỗi parent. [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq) |

## Phạm vi rủi ro và xác minh

- Developer Windows chịu rủi ro từ tooling chạy batch file. Giữ dev/test server trên loopback và tránh truyền đầu vào không tin cậy vào shell, glob hoặc quy trình giải nén.
- CI hiện chạy Linux, quyền repository chỉ đọc và bỏ lưu credential checkout. Tuy vậy, runner vẫn cài và chạy tooling dev trên PR. Giữ job PR/runner tách biệt khỏi credential triển khai và dùng registry đã được phê duyệt. Không đánh giá pipeline chỉ bằng kết quả `--omit=dev`.
- Ứng dụng production nên được phục vụ từ static build. Giữ dev server và proxy trong môi trường phát triển. Kiểm tra artifact triển khai để tránh công bố sourcemap ngoài dự định.

Không cập nhật manifest hoặc lockfile trong lần này vì thiếu tarball và audit từ registry. `npm ci` trong thư mục sạch gặp ETIMEDOUT/EACCES. Thử lại offline gặp ENOTCACHED ngay cả với `zone.js@0.15.1` của lockfile hiện tại. Cần quyền truy cập registry đã phê duyệt hoặc cache được cấp hợp lệ. Khi có quyền, ưu tiên xác minh ứng viên `cross-spawn` từ `7.1.1` trong range hiện tại với toàn bộ advisory áp dụng, clean install và regression. Security remediation chưa hoàn tất. Post-remediation audit vẫn BLOCKED. Các thay đổi ngoài range của parent cần một kế hoạch nâng tooling riêng và phê duyệt trước.

| Tiêu chí | Kết quả |
| --- | --- |
| SEC-01 | BLOCKED — audit endpoint trả EACCES cho baseline và bản hiện tại |
| SEC-02 | PASS — đối chiếu graph, phạm vi dev, các advisory đại diện và range parent |
| SEC-03–05 | BLOCKED — chưa tải được bản vá, các bản ngoài range cần kế hoạch riêng |
| SEC-06 | BLOCKED khi xác minh độc lập — PowerShell người dùng ghi nhận 0 ở production |
| SEC-07 | BLOCKED — clean install thiếu kết nối và cache |
| SEC-08–10 | PASS trên dependency đã cài — 324/324 test ở 54 spec, gồm 28 test checkout/QR, và production build thành công |
| SEC-11–12 | PASS — chỉ thêm tài liệu, ghi rõ blocker và hướng giảm thiểu |

## SOA-SEC.2 — Xác minh khả năng vá

- Trên dependency đã cài, full Angular regression đạt 324/324 test ở 54 spec. Production build PASS với cảnh báo CommonJS của `qrcode`. Smoke với thư viện `qrcode` thật tạo PNG 240 × 240 từ payload tổng hợp. Các kết quả này xác nhận baseline hiện tại.
- Registry `https://registry.npmjs.org/` trả `EACCES` khi chạy `npm ping` dù dùng cache ghi được trong workspace. Yêu cầu cấp quyền chạy npm bị chính sách môi trường từ chối. Hai endpoint audit không trả báo cáo JSON hợp lệ.
- Audit PowerShell gần nhất vẫn là baseline tham chiếu — 24 findings (0 info, 0 low, 17 moderate, 3 high, 4 critical), production 0. Audit mới trước và sau vá đều BLOCKED. Chưa áp dụng bản vá nào và chưa có số liệu mới cho các advisory còn tồn tại.
- Clean `npm ci --offline --no-audit` trong thư mục cô lập trả `ENOTCACHED` với `zone.js@0.15.1`. Dependency tree đang cài vẫn cho thấy Angular CLI 20.3.43 → MCP SDK 1.32.1 → `cross-spawn@7.0.6`.
- Trong [bốn advisory GitHub đã duyệt cho cross-spawn](https://github.com/advisories?query=ecosystem%3Anpm+affects%3Across-spawn), mốc vá mới nhất ảnh hưởng nhánh 7.x là [7.1.1](https://github.com/advisories/GHSA-w3gc-668g-rf8f). Chọn ứng viên trong range `^7.0.5` của parent sau khi đối chiếu npm audit JSON. Khi thử trên Windows, kiểm tra cả thao tác chạy batch file qua PATH vì [7.1.2 sửa regression ở đường dẫn batch file](https://github.com/moxystudio/node-cross-spawn/releases/tag/v7.1.2).
- Giữ các biện pháp giảm thiểu cho developer/CI ở trên đến khi nghiệm thu. Với các bản vá nằm ngoài range hiện tại, mở đợt nâng cấp tooling riêng để kiểm tra peer dependencies Angular/CLI/build, Vitest/Vite và các parent tương ứng trong bảng SOA-SEC.1.

### Chạy PowerShell ngoài Codex với quyền registry đã được phê duyệt

```powershell
$repo = 'D:\RentalWork\Rental_Demo_Fix_FE'
$branch = 'fix/quoc/finance-completion'
$checkpoint = '29907e90ce73175108c8a0353d8ef62a89eb42e8'
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('soa-sec2-' + [guid]::NewGuid())
git clone --no-hardlinks --branch $branch $repo $scratch
if ($LASTEXITCODE -ne 0) { throw 'Clone failed' }
Set-Location $scratch
if ((git rev-parse HEAD) -ne $checkpoint) { throw 'Unexpected HEAD' }
npm.cmd ping --fetch-retries=0 --fetch-timeout=10000
if ($LASTEXITCODE -ne 0) { throw 'Registry unavailable' }

function Save-Audit([string]$Name, [switch]$Production) {
    $auditArgs = @('audit', '--json')
    if ($Production) { $auditArgs += '--omit=dev' }
    $report = npm.cmd @auditArgs
    $report | Set-Content -Encoding UTF8 "$scratch-$Name.json"
    $audit = $report | Out-String | ConvertFrom-Json
    if ($audit.error -or $null -eq $audit.metadata.vulnerabilities) {
        throw "Invalid audit response for $Name"
    }
    $audit.metadata.vulnerabilities
}

Save-Audit before
Save-Audit before-prod -Production
npm.cmd view cross-spawn@7.1 version
# After reviewing the before audit, try the compatible targeted refresh.
npm.cmd update cross-spawn --package-lock-only
if ($LASTEXITCODE -ne 0) { throw 'Targeted update failed' }
git diff -- package.json package-lock.json
# Verify ranges and unrelated churn before proceeding.
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'Clean npm ci failed' }
npm.cmd ls cross-spawn --all
Save-Audit after
Save-Audit after-prod -Production
npm.cmd exec -- ng test --watch=false
if ($LASTEXITCODE -ne 0) { throw 'Angular regression failed' }
npm.cmd exec -- ng build --configuration production
if ($LASTEXITCODE -ne 0) { throw 'Production build failed' }
git diff --check
```

Đối chiếu từng advisory và từng bản sao trong lockfile trước khi đưa thay đổi từ thư mục thử nghiệm về workspace. Tiếp tục xử lý Critical, High rồi Moderate theo range của parent và chạy lại toàn bộ bộ kiểm tra trên lockfile chốt, gồm smoke QR PNG 240 × 240 bằng payload tổng hợp. Không dùng `npm audit fix --force`. SOA-SEC.2 chưa nghiệm thu remediation.
