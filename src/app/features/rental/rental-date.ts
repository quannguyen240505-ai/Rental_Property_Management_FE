import { Pipe, PipeTransform } from "@angular/core";

export function parseVietnameseDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;

  const [, day, month, year] = match;
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const monthLengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  return y >= 1000 && m >= 1 && m <= 12 && d >= 1 && d <= monthLengths[m - 1]
    ? year + "-" + month + "-" + day
    : null;
}

export function formatRentalDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return "";
  const [, year, month, day] = match;
  const display = day + "/" + month + "/" + year;
  return parseVietnameseDate(display) ? display : "";
}

@Pipe({ name: "rentalDate", standalone: true })
export class RentalDatePipe implements PipeTransform {
  transform(value: string): string {
    return formatRentalDate(value);
  }
}
