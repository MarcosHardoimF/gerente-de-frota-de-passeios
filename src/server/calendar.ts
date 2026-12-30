/** Reads a Google calendar through its "secret address in iCal format". Read only: that address cannot change anything. */

/** Its message is one of the app's error codes. */
export class CalendarError extends Error {}

/** Only Google's own secret addresses, so this never fetches anywhere else. */
export const SECRET_LINK = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[A-Za-z0-9._%+@-]{3,200}\/private-[A-Za-z0-9]{8,100}\/basic\.ics$/;

export async function openCalendar(link: string): Promise<Response> {
  if (!SECRET_LINK.test(link)) throw new CalendarError("cal_link");
  let res: Response;
  try {
    res = await fetch(link, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new CalendarError("cal_down");
  }
  if (res.ok && res.body) return res;
  console.error("calendar refused", res.status);
  throw new CalendarError([401, 403, 404, 410].includes(res.status) ? "cal_link" : "cal_down");
}

/** Reads just the beginning, to be sure it is a calendar and learn its name. */
export async function calendarName(link: string): Promise<string> {
  const reader = (await openCalendar(link)).body!.getReader();
  const dec = new TextDecoder();
  let head = "";
  try {
    while (head.length < 4000) {
      const { done, value } = await reader.read();
      if (done) break;
      head += dec.decode(value, { stream: true });
    }
  } catch {
    throw new CalendarError("cal_down");
  } finally {
    void reader.cancel().catch(() => {});
  }
  if (!head.startsWith("BEGIN:VCALENDAR")) throw new CalendarError("cal_link");
  const name = head.replace(/\r?\n[ \t]/g, "").match(/^X-WR-CALNAME:(.*)$/m)?.[1] ?? "";
  return name.replace(/\\(.)/g, "$1").trim().slice(0, 100) || "Google";
}
