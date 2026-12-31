import { formatRentalDate, parseVietnameseDate, RentalDatePipe } from "./rental-date";

describe("Vietnamese Rental dates", () => {
  it.each([
    ["01/11/2026", "2026-11-01"],
    ["01/05/2027", "2027-05-01"],
    ["23/11/2026", "2026-11-23"],
    ["29/02/2028", "2028-02-29"],
  ])("round-trips manual %s and ISO %s through the list/detail formatter", (display, iso) => {
    expect(parseVietnameseDate(display)).toBe(iso);
    expect(new RentalDatePipe().transform(JSON.parse(JSON.stringify(iso)))).toBe(display);
  });

  it.each(["29/02/2027", "00/01/2026", "01/13/2026", "01/05/27", "2026-11-01"])(
    "rejects invalid manual input %s", value => expect(parseVietnameseDate(value)).toBeNull(),
  );

  it("passes a native picker ISO value to the same visible Vietnamese input", () => {
    const control = document.createElement("input");
    control.type = "date";
    control.value = "2026-11-01";
    expect(formatRentalDate(control.value)).toBe("01/11/2026");
  });

  it("does not accept a timestamp as an API date-only value", () => {
    expect(formatRentalDate("2026-11-01T00:00:00.000Z")).toBe("");
  });
});
