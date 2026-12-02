/**
 * A date some working days on, skipping Saturday and Sunday
 *
 * @example
 *   addWorkingDays('2026-12-01', 3); // '2026-12-04'
 *
 * @param iso - The start date, `YYYY-MM-DD`
 * @param days - Working days to add
 * @returns The new date, `YYYY-MM-DD`
 */
const addWorkingDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return d.toISOString().slice(0, 10);
};

export default addWorkingDays;
