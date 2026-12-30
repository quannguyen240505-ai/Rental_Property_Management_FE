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
let browser;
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
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({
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
  let partialApproval = null;
  let receipt = null,
    contract = null,
    invoice = null,
    applied = 0;
  const requests = [];
  const unhandled = [];
  await page.addInitScript(() => {
    sessionStorage.setItem("accessToken", "fixture-token");
    sessionStorage.setItem("role", "OWNER");
    sessionStorage.setItem("userId", "31000000-0000-4000-8000-000000000001");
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
    if (p === "/api/users/me") result = { ...user, role: "OWNER",
      id: "31000000-0000-4000-8000-000000000001" };
    else if (p === "/api/properties/" + ids.property)
      result = { id: ids.property, name: "An Nhiên", address: "Quy Nhơn" };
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
        holdStatus: hold.status,
      };
    else if (p === "/api/rooms/" + ids.room) result = room;
    else if (p === "/api/tenant-profiles") result = [tenant];
    else if (p === "/api/tenant-profiles/" + ids.tenant) result = tenant;
    else if (p === "/api/room-holds") result = [hold];
    else if (p === "/api/room-holds/" + ids.hold) result = { ...hold, roomStatus: room.status };
    else if (p === "/api/room-holds/" + ids.hold + "/deposit-eligibility")
      result = { ...hold, holdId: hold.id, holdStatus: hold.status, roomStatus: room.status,
        expiresAt: hold.expiresAt + "+07:00", eligible: hold.status === "PENDING_VERIFICATION", reason: null };
    else if (p === "/api/room-holds/" + ids.hold + "/approval-readiness") {
      const eligible = hold.status === "PENDING_VERIFICATION" && receipt?.status === "OWNER_VERIFIED";
      result = { holdId: hold.id, roomId: hold.roomId, expiresAt: hold.expiresAt + "+07:00",
        eligible, reasonCode: eligible ? "ELIGIBLE" : !receipt ? "RECEIPT_NOT_FOUND" : "RECEIPT_NOT_OWNER_VERIFIED",
        ...(eligible ? { verificationReference: receipt.receiptReference } : {}) };
    } else if (p.endsWith("/approve")) {
      assert.equal(method, "POST");
      assert.deepEqual(body, { verificationReference: receipt.receiptReference });
      assert.equal(receipt.status, "OWNER_VERIFIED");
      hold.status = "APPROVED";
      room.status = "RESERVED";
      result = { ...hold, roomStatus: room.status, verificationReference: receipt.receiptReference };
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
        collectedBy: "31000000-0000-4000-8000-000000000001",
        createdAt: "2026-12-04T01:00:00",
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
    else if (p === "/api/payments/contracts/" + ids.contract + "/deposit-topups") {
      if (method === "GET") result = topup ? [topup] : [];
      else {
        assert.equal(method, "POST");
        assert.equal(body.amount, 1000000);
        assert.ok(body.idempotencyKey);
        topup = { ...body, id: ids.topup, contractId: ids.contract, status: "REPORTED" };
        result = topup;
      }
    } else if (p.endsWith("/deposit-topups/" + ids.topup + "/verify")) {
      assert.equal(method, "POST");
      topup.status = "OWNER_VERIFIED";
      result = topup;
    } else if (p.endsWith("/verify")) {
      receipt.status = "OWNER_VERIFIED";
      result = receipt;
    } else if (p === "/api/contracts" && method === "GET")
      result = contract ? [contract] : [];
    else if (p === "/api/contracts" && method === "POST") {
      assert.equal(body.holdId, ids.hold);
      assert.equal(body.roomId, ids.room);
      assert.equal(body.tenantProfileId, ids.tenant);
      contract = { ...body, id: ids.contract, status: "DRAFT" };
      result = contract;
    } else if (p.endsWith("/deposit-summary"))
      result = {
        contractId: ids.contract,
        depositRequired: 2000000,
        depositApplied: applied,
        depositRemaining: 2000000 - applied,
      };
    else if (p.endsWith("/deposits/topups")) {
      assert.deepEqual(body, { receiptId: ids.topup });
      assert.equal(topup.status, "OWNER_VERIFIED");
      applied = 2000000;
      result = { contractId: ids.contract, depositRequired: 2000000,
        depositApplied: applied, depositRemaining: 0 };
    } else if (p.endsWith("/deposits")) {
      assert.deepEqual(body, { receiptId: ids.receipt });
      applied = 1000000;
      result = {
        contractId: ids.contract,
        depositRequired: 2000000,
        depositApplied: applied,
        depositRemaining: 2000000 - applied,
      };
    } else if (p.endsWith("/activate")) {
      assert.equal(applied, 2000000);
      contract.status = "ACTIVE";
      hold.status = "CONSUMED";
      room.status = "OCCUPIED";
      result = contract;
    } else if (p === "/api/contracts/" + ids.contract) result = contract;
    else if (p === "/api/invoices/rental-periods") {
      const key = { contractId: ids.contract, roomId: ids.room, propertyId: ids.property, periodNumber: 1 };
      assert.equal(contract.status, "ACTIVE");
      if (method === "GET") {
        for (const [name, value] of Object.entries(key)) assert.equal(u.searchParams.get(name), String(value));
        result = { context: { ...key, periodStart: "2026-12-01",
          periodEndExclusive: "2027-01-01", billableUntilExclusive: "2027-01-01",
          applicableFees: [], applicableFeesStatus: "CONFIRMED", applicableFeesVersion: 1,
          applicableFeesFingerprint: "a".repeat(64) }, invoices: invoice ? [invoice] : [] };
      } else {
        assert.equal(method, "POST");
        assert.deepEqual(body, key);
        assert.equal(Object.hasOwn(body, "dueDate"), false);
        const lines = [
          ["RENT", "Tiền thuê", 1, 1800000], ["ELECTRICITY", "Điện", 150, 3500], ["WATER", "Nước", 15, 15000],
        ].map(([type, description, quantity, unitPrice], id) =>
          ({ id: String(id), type, description, quantity, unitPrice, amount: quantity * unitPrice }));
        const totalAmount = lines.reduce((sum, line) => sum + line.amount, 0);
        assert.equal(totalAmount, 2550000);
        invoice = { ...key, id: ids.invoice, tenantUserId: ids.user, rentalPeriodNumber: key.periodNumber,
          status: "DRAFT", issueDate: null, dueDate: null, lines, totalAmount, paidAmount: 0, outstandingAmount: totalAmount };
        result = invoice;
      }
    } else if (p.endsWith("/issue")) {
      invoice.status = "ISSUED";
      invoice.issueDate = "2026-12-04";
      invoice.dueDate = "2026-12-09";
      result = invoice;
    } else if (p === "/api/invoices") result = invoice ? [invoice] : [];
    else if (p === "/api/invoices/" + ids.invoice) result = invoice;
    else if (p === "/api/invoices/" + ids.invoice + "/partial-payment-approvals")
      result = partialApproval ? [partialApproval] : [];
    else if (p.startsWith("/api/invoices/" + ids.invoice + "/partial-payment-approvals/") && method === "PUT") {
      assert.equal(body.amount, 1000000);
      assert.ok(body.reason);
      partialApproval = { ...body, id: p.split("/").pop(), invoiceId: ids.invoice, status: "AVAILABLE",
        approvedBy: "31000000-0000-4000-8000-000000000001", approvedAt: "2026-12-04T03:00:00" };
      result = partialApproval;
    }
    else if (p.endsWith("/payment-history") || p.endsWith("/payment-collections")) result = [];
    else if (p.endsWith("/payment-extensions/details")) result = {
      originalDueDate: invoice?.originalDueDate ?? invoice?.dueDate ?? null,
      effectiveDueDate: invoice?.dueDate ?? null,
      maxDueDate: "2026-12-30",
      earliestRequestedDueDate: "2026-12-10",
      approvedCount: 0,
      remainingApprovals: 2,
      history: [],
    };
    else if (
      p === `/api/invoices/${ids.invoice}/manual-payments` &&
      method === "POST"
    ) {
      assert.equal(body.amount, 1000000);
      assert.ok(body.idempotencyKey);
      assert.equal(body.reference, "CASH-DEMO-001");
      assert.equal(body.approvalId, partialApproval.id);
      partialApproval.status = "USED";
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
      unhandled.push([method, p]);
      return route.fulfill({
        status: 404,
        json: { message: "Fixture endpoint missing" },
      });
    }
    return route.fulfill({ status: 200, json: result });
  });
  console.log("NAVIGATE");
  await page.goto(origin + "/payments/deposit-receipts?holdId=" + ids.hold);
  await page.getByLabel("Số tiền cọc (VNĐ)").fill("1.000.000");
  await page.getByLabel("Phương thức thu").selectOption("BANK_TRANSFER");
  await page.getByRole("button", { name: "Lập phiếu thu", exact: true }).click();
  await page.getByRole("button", { name: "Kiểm tra phiếu thu gốc" }).click();
  console.log("VERIFY AND APPROVE");
  await page.getByRole("button", { name: "Xác minh tiền thực nhận", exact: true }).click();
  await page.getByRole("button", { name: "Đã nhận đủ tiền, xác minh", exact: true }).click();
  await page.getByRole("button", { name: "Duyệt giữ phòng", exact: true }).click();
  await page.getByText("Đã duyệt giữ phòng.", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Tạo hợp đồng thuê", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/owner/contracts/new" &&
    url.searchParams.get("holdId") === ids.hold && url.searchParams.get("roomId") === ids.room);
  await page.waitForFunction((id) => document.querySelector("#tenantProfileId")?.value === id, ids.tenant);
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
    .getByRole("heading", { name: "Bàn giao phòng" })
    .waitFor();
  assert.equal(await page.locator(".status").textContent(), "ACTIVE");
  assert.equal(hold.status, "CONSUMED");
  assert.equal(room.status, "OCCUPIED");
  console.log("BILLING");
  await page.goto(origin + "/owner/billing");
  await page.getByRole("button", { name: "Hóa đơn", exact: true }).click();
  const periodPanel = page.locator("section.panel").filter({
    has: page.getByRole("heading", { name: "Hóa đơn kỳ thuê", exact: true }),
  });
  await periodPanel.getByLabel("Hợp đồng và người thuê").selectOption(ids.contract);
  await periodPanel.getByRole("button", { name: "Tra cứu kỳ thuê" }).click();
  await periodPanel.getByRole("button", { name: "Lập hóa đơn kỳ thuê" }).click();
  await page.getByText("Đã lập hóa đơn nháp theo kỳ thuê.", { exact: true }).waitFor();
  await page.locator(".totals").getByText("2.550.000 đ", { exact: true }).first().waitFor();
  assert.equal(invoice.tenantUserId, ids.user);
  await page.getByText("Hạn thanh toán sẽ có sau khi phát hành.").waitFor();
  await page.getByLabel("Xác nhận phát hành hóa đơn này").check();
  await page.getByRole("button", { name: "Phát hành", exact: true }).click();
  await page.getByText("Đã phát hành hóa đơn.", { exact: true }).waitFor();
  await page.getByText("Hạn: 09/12/2026", { exact: true }).waitFor();
  const approvalAmount = page.getByLabel("Số tiền được phép thu (đ)");
  const approvePartial = page.getByRole("button", { name: "Ghi nhận phê duyệt" });
  await page.getByLabel("Lý do phê duyệt").fill("Thỏa thuận thanh toán từng phần QA");
  await approvalAmount.fill("1.8");
  assert.equal(await approvePartial.isDisabled(), true);
  await approvalAmount.fill("1.000.000");
  await approvePartial.click();
  const approvals = page.getByLabel("Phê duyệt cho khoản thu từng phần");
  await approvals.locator("option").filter({ hasText: "Thỏa thuận thanh toán từng phần QA" }).waitFor({ state: "attached" });
  await approvals.selectOption(partialApproval.id);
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
  assert.deepEqual(unhandled, []);
  console.log(
    "PASS: receipt create/verify/approve → create draft → apply deposit → top up/verify/apply remaining 1,000,000 → activate → invoice 2,550,000 VND → issue → manual payment 1,000,000 → debt 1,550,000. Fixture APIs; not live backend.",
  );
  await browser.close();
  server.close();
})().catch(async (e) => {
  console.error(e);
  await browser?.close();
  server.close();
  process.exitCode = 1;
});
