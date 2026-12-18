/**
 * Whether a person has switched off any of these notifications
 *
 * One rule for the bell and the inbox: a notification switched off in
 * Settings > Notifications (by the person, or by an admin for them) sends no
 * email either. Gregory Swartberg at Cru Wine had switched off every order
 * notification and still received every PCO email (Kevin, 18 Dec 2026).
 *
 * @example
 *   hasOptedOut(user.notificationPreferences, ['status_update']);
 *
 * @param prefs - The person's stored switches
 * @param types - The notification types an email stands for; any one off is enough
 * @returns True when the person should not be emailed
 */
const hasOptedOut = (
  prefs: { disabledTypes?: string[]; adminDisabledTypes?: string[] } | null | undefined,
  types: string[],
) =>
  !!prefs &&
  types.some((type) => prefs.adminDisabledTypes?.includes(type) || prefs.disabledTypes?.includes(type));

export default hasOptedOut;
