/** Synthetic library calendars: month-day → name. Countries not listed have no calendar (weekends only). */
export const LIBRARY_HOLIDAYS: Record<string, Record<string, string>> = {
  IN: { "01-26": "Republic Day", "08-15": "Independence Day", "10-02": "Gandhi Jayanti", "12-25": "Christmas Day" },
  AE: { "01-01": "New Year's Day", "12-02": "National Day", "12-03": "National Day holiday" },
  HK: { "01-01": "The first day of January", "07-01": "HKSAR Establishment Day", "10-01": "National Day", "12-25": "Christmas Day" },
  GB: { "01-01": "New Year's Day", "12-25": "Christmas Day", "12-26": "Boxing Day" },
};

/** Weekend days (0 = Sunday) per country; everyone else works Monday to Friday. */
export const WEEKENDS: Record<string, number[]> = { AE: [0, 6] };
export const DEFAULT_WEEKEND = [0, 6];
