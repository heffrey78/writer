/** Days as a cook reads them: a day of the log is the cook's own, so it's never moved to another time zone. */

const at = (day: string) => new Date(`${day}T00:00:00Z`);
const long = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeZone: "UTC" });
const short = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", timeZone: "UTC" });

/** "30 December 2026". */
export const longDay = (day: string): string => long.format(at(day));

/** "12 December", with its year where that isn't this one. */
export const dayIn = (day: string, today: string): string => (day.slice(0, 4) === today.slice(0, 4) ? short : long).format(at(day));
