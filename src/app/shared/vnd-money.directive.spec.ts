import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { FormsModule } from "@angular/forms";
import { VndMoneyDirective, parseVnd } from "./vnd-money.directive";
@Component({
  standalone: true,
  imports: [FormsModule, VndMoneyDirective],
  template: `<input
      vndMoney
      name="money"
      [(ngModel)]="amount"
      #value="ngModel"
    /><span>{{ value.invalid }}</span>`,
})
class Host {
  amount: number | null = null;
}
describe("Vietnamese money input", () => {
  it.each([
    ["1800000", 1800000],
    ["1.800.000", 1800000],
    ["3.500", 3500],
    ["15.000", 15000],
    ["0", 0],
    ["", null],
  ])("parses %s as integer VND", (text, expected) =>
    expect(parseVnd(text)).toBe(expected),
  );
  it.each(["1.8", "1.800000", "1,5", "-100", "1e6", "9007199254740992"])(
    "rejects ambiguous/fractional/unsafe input %s",
    (text) => expect(Number.isNaN(parseVnd(text))).toBe(true),
  );
  it("binds actual input to integer money and marks malformed grouping invalid", async () => {
    const f = TestBed.createComponent(Host);
    f.detectChanges();
    await f.whenStable();
    const input = f.nativeElement.querySelector("input") as HTMLInputElement;
    input.value = "1.800.000";
    input.dispatchEvent(new Event("input"));
    await f.whenStable();
    expect(f.componentInstance.amount).toBe(1800000);
    input.value = "1.8";
    input.dispatchEvent(new Event("input"));
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    expect(f.nativeElement.querySelector("span").textContent).toBe("true");
  });
});
