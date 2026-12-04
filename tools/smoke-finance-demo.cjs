// Fixture-only UI regression. This is NOT a live service integration test.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const assets = path.resolve(__dirname, "../dist/rental/browser");
const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
};
const server = http.createServer((req, res) => {
  const relative = new URL(req.url, "http://localhost").pathname;
  let file = path.join(assets, relative);
  if (
    !file.startsWith(assets) ||
    !fs.existsSync(file) ||
    fs.statSync(file).isDirectory()
  )
    file = path.join(assets, "index.html");
  res.setHeader(
    "Content-Type",
    types[path.extname(file)] || "application/octet-stream",
  );
  fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise((resolve) => server.listen(4300, "127.0.0.1", resolve));
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {}),
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1050 },
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("PAGE ERROR", e.message);
  });
  page.on("console", (m) => console.log("CONSOLE", m.text()));
  const ids = {
    property: "10000000-0000-4000-8000-000000000001",
    room: "20000000-0000-4000-8000-000000000001",
    user: "30000000-0000-4000-8000-000000000001",
    tenant: "40000000-0000-4000-8000-000000000001",
    hold: "50000000-0000-4000-8000-000000000001",
    receipt: "60000000-0000-4000-8000-000000000001",
    contract: "70000000-0000-4000-8000-000000000001",
    topup: "90000000-0000-4000-8000-000000000001",
    invoice: "80000000-0000-4000-8000-000000000001",
  };
  const room = {
    id: ids.room,
    propertyId: ids.property,
    code: "A101",
    title: "Phòng ban công",
    monthlyRent: 1800000,
    status: "RESERVED_PENDING",
    published: true,
  };
  const user = {
    id: ids.user,
    fullName: "Nguyễn An",
    phone: "0901234567",
    email: "an@example.test",
    role: "CUSTOMER",
    status: "ACTIVE",
  };
  const tenant = { ...user, id: ids.tenant, userId: ids.user };
  const hold = {
    id: ids.hold,
    propertyId: ids.property,
    roomId: ids.room,
    customerId: ids.user,
    status: "PENDING_VERIFICATION",
    expiresAt: "2027-12-31T12:00:00",
  };
  let topup = null;
  let receipt = null,
    contract = null,
    invoice = null,
    applied = 0;
  const requests = [];
  await page.addInitScript(() => {
    sessionStorage.setItem("accessToken", "fixture-token");
    sessionStorage.setItem("role", "OWNER");
    sessionStorage.setItem("expiresAt", "2099-01-01T00:00:00Z");
  });
  await page.route("**/api/**", async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      p = u.pathname,
      method = req.method(),
      body = req.postDataJSON();
    requests.push({ method, p, body });
    let result;
    if (p === "/api/users/me") result = { ...user, role: "OWNER" };
    else if (p === "/api/users") result = [user];
    else if (p === "/api/properties")
      result = [{ id: ids.property, name: "An Nhiên", address: "Quy Nhơn" }];
    else if (p === "/api/rooms") result = [room];
    else if (p.endsWith("/contract-eligibility"))
      result = {
        roomId: ids.room,
        propertyId: ids.property,
        eligible: hold.status === "APPROVED",
        roomStatus: room.status,
        holdId: ids.hold,
        customerId: ids.user,
        requiresHoldId: true,
      };
    else if (p === "/api/rooms/" + ids.room) result = room;
    else if (p === "/api/tenant-profiles") result = [tenant];
    else if (p === "/api/tenant-profiles/" + ids.tenant) result = tenant;
    else if (p === "/api/room-holds") result = [hold];
    else if (p.endsWith("/approve")) {
      hold.status = "APPROVED";
      room.status = "RESERVED";
      result = hold;
    } else if (p === "/api/deposit-receipts" && method === "GET")
      result = receipt ? [receipt] : [];
    else if (p === "/api/deposit-receipts" && method === "POST") {
      receipt = {
        ...body,
        id: ids.receipt,
        receiptCode: "DC-DEMO",
        receiptReference: "DC-DEMO",
        roomId: ids.room,
        propertyId: ids.property,
        customerId: ids.user,
        status: "REPORTED",
      };
      result = receipt;
    } else if (p.endsWith("/rental-eligibility"))
      result = {
        ...receipt,
        receiptId: ids.receipt,
        verified: receipt.status === "OWNER_VERIFIED",
        eligible: receipt.status === "OWNER_VERIFIED",
        reason: null,
      };
    else if (p.endsWith("/verify")) {
      receipt.status = "OWNER_VERIFIED";
      result = receipt;
    } else if (p === "/api/contracts" && method === "GET")
      result = contract ? [contract] : [];
    else if (p === "/api/contracts" && method === "POST") {
      contract = { ...body, id: ids.contract, status: "DRAFT" };
      result = contract;
    } else if (p.endsWith("/deposit-summary"))
      result = {
        contractId: ids.contract,
        depositRequired: 2000000,
        depositApplied: applied,
        depositRemaining: 2000000 - applied,
      };
    else if (p.endsWith("/deposits")) {
      assert.deepEqual(body, { receiptId: ids.receipt });
      applied = 1000000;
      result = {
        contractId: ids.contract,
        depositRequired: 2000000,
        depositApplied: applied,
        depositRemaining: 2000000 - applied,
      };
    } else if (p.endsWith("/activate")) {
      contract.status = "ACTIVE";
      result = contract;
    } else if (p === "/api/contracts/" + ids.contract) result = contract;
    else if (p === "/api/invoices" && method === "POST") {
      assert.equal(Object.hasOwn(body, "dueDate"), false);
      assert.equal(
        body.lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0),
        2550000,
      );
      assert.equal(body.tenantUserId, ids.user);
      invoice = {
        ...body,
        id: ids.invoice,
        status: "DRAFT",
        issueDate: null,
        dueDate: null,
        totalAmount: 2550000,
        paidAmount: 0,
        outstandingAmount: 2550000,
      };
      result = invoice;
    } else if (p.endsWith("/issue")) {
      invoice.status = "ISSUED";
      invoice.issueDate = "2026-12-04";
      invoice.dueDate = "2026-12-09";
      result = invoice;
    } else if (p === "/api/invoices") result = invoice ? [invoice] : [];
    else if (
      p === `/api/invoices/${ids.invoice}/manual-payments` &&
      method === "POST"
    ) {
      assert.equal(body.amount, 1000000);
      assert.ok(body.idempotencyKey);
      assert.equal(body.reference, "CASH-DEMO-001");
      invoice.paidAmount = 1000000;
      invoice.outstandingAmount = 1550000;
      invoice.status = "PARTIALLY_PAID";
      result = invoice;
    } else if (p === "/api/debts")
      result = {
        invoiceCount: invoice ? 1 : 0,
        totalAmount: invoice?.totalAmount || 0,
        paidAmount: invoice?.paidAmount || 0,
        outstandingAmount: invoice?.outstandingAmount || 0,
        overdueAmount: 0,
      };
    else if (p.startsWith("/api/notifications")) result = [];
    else {
      console.log("UNHANDLED", method, p);
      return route.fulfill({
        status: 404,
        json: { message: "Fixture endpoint missing" },
      });
    }
    return route.fulfill({ status: 200, json: result });
  });
  console.log("NAVIGATE");
  await page.goto("http://127.0.0.1:4300/payments/deposit-receipts");
  console.log("SELECT PROPERTY");
  await page.getByLabel("Khu trọ", { exact: true }).selectOption(ids.property);
  await page.getByLabel("Phòng", { exact: true }).selectOption(ids.room);
  console.log("SELECT HOLD");
  await page.getByLabel("Khách giữ phòng").selectOption(ids.hold);
  await page.getByLabel("Số tiền cọc (VND)").fill("1.000.000");
  await page
    .getByRole("button", { name: "Tạo phiếu thu", exact: true })
    .click();
  console.log("VERIFY");
  await page
    .getByRole("button", { name: "OWNER xác minh phiếu", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Đã nhận đủ tiền, xác minh", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Duyệt giữ phòng", exact: true })
    .click();
  await page
    .getByText("Đã duyệt giữ phòng. Có thể tạo hợp đồng cho khách này.")
    .waitFor();
  await page
    .getByRole("link", { name: "Tạo hợp đồng thuê", exact: true })
    .click();
  await page.waitForURL("**/owner/contracts/new");
  console.log("SELECT PROPERTY");
  await page.getByLabel("Khu trọ", { exact: true }).selectOption(ids.property);
  await page.getByLabel("Phòng", { exact: true }).selectOption(ids.room);
  await page.getByLabel("Người thuê", { exact: true }).selectOption(ids.tenant);
  await page.getByLabel("Ngày bắt đầu").fill("2026-12-01");
  await page.getByLabel("Ngày kết thúc").fill("2027-12-01");
  await page.getByLabel("Tiền cọc yêu cầu (VNĐ)").fill("2.000.000");
  await page.getByRole("button", { name: "Tạo hợp đồng", exact: true }).click();
  await page.getByLabel("Phiếu thu đã xác minh").selectOption(ids.receipt);
  page.on("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Áp dụng tiền cọc", exact: true })
    .click();
  await page
    .getByText("Đã áp dụng phiếu thu. Tổng cọc được tính lại từ Backend.")
    .waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Kích hoạt hợp đồng", exact: true })
      .isDisabled(),
    true,
  );
  await page.getByLabel("Số tiền thu thêm (đ)").fill("1.000.000");
  await page
    .getByRole("button", { name: "Ghi nhận khoản thu thêm", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Xác nhận đã nhận tiền", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Áp dụng vào tiền cọc", exact: true })
    .click();
  await page
    .getByText(
      "Đã cập nhật tiền cọc từ Rental. Gửi lại cùng phiếu không cộng tiền lần hai.",
    )
    .waitFor();
  await page
    .getByRole("button", { name: "Kích hoạt hợp đồng", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Trả phòng và quyết toán" })
    .waitFor();
  console.log("NAVIGATE");
  await page.goto("http://127.0.0.1:4300/owner/billing");
  await page.getByRole("button", { name: "Hóa đơn", exact: true }).click();
  await page.getByLabel("Hợp đồng và người thuê").selectOption(ids.contract);
  assert.equal(await page.locator('form input[type="date"]').count(), 0);
  await page.getByText("Hạn thanh toán được xác định khi phát hành hóa đơn.").waitFor();
  await page
    .getByRole("button", { name: "+ Thêm khoản thu", exact: true })
    .click();
  await page
    .getByRole("button", { name: "+ Thêm khoản thu", exact: true })
    .click();
  const lines = page.locator(".line");
  await lines.nth(1).locator("select").selectOption("ELECTRICITY");
  await lines.nth(1).getByLabel("Nội dung").fill("Điện");
  await lines.nth(1).getByLabel("Số lượng").fill("150");
  await lines.nth(1).getByLabel("Đơn giá (đ)").fill("3.500");
  await lines.nth(2).locator("select").selectOption("WATER");
  await lines.nth(2).getByLabel("Nội dung").fill("Nước");
  await lines.nth(2).getByLabel("Số lượng").fill("15");
  await lines.nth(2).getByLabel("Đơn giá (đ)").fill("15.000");
  await page.getByText("Tạm tính: 2.550.000 đ").waitFor();
  await lines.nth(0).getByLabel("Đơn giá (đ)").fill("1.8");
  assert.equal(
    await page
      .getByRole("button", { name: "Tạo hóa đơn nháp", exact: true })
      .isDisabled(),
    true,
  );
  await lines.nth(0).getByLabel("Đơn giá (đ)").fill("1.800.000");
  await page
    .getByRole("button", { name: "Tạo hóa đơn nháp", exact: true })
    .click();
  await page.getByText("Hạn thanh toán sẽ có sau khi phát hành.").waitFor();
  await page.getByLabel("Xác nhận phát hành hóa đơn này").check();
  await page.getByRole("button", { name: "Phát hành", exact: true }).click();
  await page.getByText("Đã phát hành hóa đơn.", { exact: true }).waitFor();
  await page.getByText("Hạn: 09/12/2026", { exact: true }).waitFor();
  await page.getByLabel("Số tiền (đ)", { exact: true }).fill("1.000.000");
  await page
    .getByLabel("Mã phiếu tiền mặt / mã giao dịch ngân hàng")
    .fill("CASH-DEMO-001");
  await page
    .getByRole("button", { name: "Xác nhận đã thu tiền", exact: true })
    .click();
  await page
    .getByText("Đã cập nhật thanh toán và công nợ.", { exact: true })
    .waitFor();
  await page
    .locator("app-debt-summary")
    .getByText("1.550.000 đ", { exact: true })
    .waitFor();
  assert.equal(
    requests.filter(
      (r) => r.p.endsWith("/manual-payments") && r.method === "POST",
    ).length,
    1,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: receipt create/verify/approve → create draft → apply deposit → top up/verify/apply remaining 1,000,000 → activate → invoice 2,550,000 VND → issue → manual payment 1,000,000 → debt 1,550,000. Fixture APIs; not live backend.",
  );
  await browser.close();
  server.close();
})().catch((e) => {
  console.error(e);
  server.close();
  process.exit(1);
});
