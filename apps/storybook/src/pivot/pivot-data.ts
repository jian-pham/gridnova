/**
 * Demo data for the pivot pages: sales over three years, with a region, a city in it, a
 * product, a quantity, an amount and a cost, the same every time.
 */
import type { ColumnDef } from 'gridnova';
import { money, PRODUCTS, REGIONS, seeded, type Row } from '../support';

export const CITIES: Record<string, string[]> = {
  North: ['Hanoi', 'Haiphong'],
  South: ['Saigon', 'Can Tho'],
  East: ['Da Nang', 'Hue'],
  West: ['Da Lat', 'Pleiku'],
};

const pad = (n: number) => String(n).padStart(2, '0');

/** `n` sales lines from January 2024 to December 2026. */
export function salesRows(n: number): Row[] {
  const rnd = seeded(11);
  const rows: Row[] = [];
  for (let i = 1; i <= n; i++) {
    const region = REGIONS[Math.floor(rnd() * REGIONS.length)]!;
    const cities = CITIES[region]!;
    const year = 2024 + Math.floor(rnd() * 3);
    const month = Math.floor(rnd() * 12);
    const qty = 1 + Math.floor(rnd() * 20);
    const price = 50 + Math.round(rnd() * 950);
    rows.push({
      id: i,
      region,
      city: cities[Math.floor(rnd() * cities.length)],
      product: PRODUCTS[Math.floor(rnd() * PRODUCTS.length)],
      date: `${year}-${pad(month + 1)}-${pad(1 + Math.floor(rnd() * 28))}`,
      qty,
      amount: qty * price,
      cost: Math.round(qty * price * (0.55 + rnd() * 0.3)),
    });
  }
  return rows;
}

/** The columns of `salesRows`. */
export const salesColumns: ColumnDef<Row>[] = [
  { field: 'region', header: 'Region', width: 100 },
  { field: 'city', header: 'City', width: 110 },
  { field: 'product', header: 'Product', width: 110 },
  { field: 'date', header: 'Date', width: 110, type: 'date' },
  { field: 'qty', header: 'Qty', width: 80, type: 'number' },
  { field: 'amount', header: 'Amount', width: 110, type: 'number', numberFormat: money },
  { field: 'cost', header: 'Cost', width: 110, type: 'number', numberFormat: money },
];
