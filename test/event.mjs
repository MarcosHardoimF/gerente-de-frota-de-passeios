// Reading calendar events: run with `node test/event.mjs`. Names and numbers are made up.
import assert from "node:assert/strict";
import { build } from "esbuild";
const out = await build({ entryPoints: ["src/shared.ts"], bundle: true, format: "esm", write: false });
const { readEvent } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const read = (o, typed = "example") => readEvent({ id: "1", title: "Ms. Example", text: "", place: "", date: "2026-01-01", time: "10:00", ...o }, typed, "2026-06-01");
const has = (o, want, typed) => { const got = read(o, typed); for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, `${k} in ${JSON.stringify(got)}`); };

has({ text: "From\nMCO\n\nTo\nMiami Beach\n\n+1 305 555 0101\n2 people\nOne dog\n$120" }, { pickup: "MCO", dropoff: "Miami Beach", phone: "+1 305 555 0101", pax: "2", total: "", private_note: "One dog\n$120", date: undefined, time: undefined });
has({ date: "2026-06-02", text: "Collect $1,200 plus tip\nFrom MCO to Boca Raton" }, { date: "2026-06-02", time: "10:00", collect: true, total: "1200", pickup: "MCO", dropoff: "Boca Raton", private_note: "Collect $1,200 plus tip" });
has({ date: "2026-06-02", time: "", text: "MIA → Weston\nTotal: 150\nDriver: $100" }, { time: undefined, date: "2026-06-02", pickup: "MIA", dropoff: "Weston", total: "150", pay: "100", collect: false, private_note: "" });
has({ text: "From JetBlue 300\nTo 100 Example Ave\nNeed to call before" }, { pickup: "JetBlue 300", dropoff: "100 Example Ave", private_note: "Need to call before" });
has({ title: "Airport run", place: "FLL", text: "Passenger: Ms. Example\nGate code 4412" }, { passenger: "Ms. Example", pickup: "FLL", private_note: "Airport run\nGate code 4412" });
has({ title: "Airport run", text: "for ms example, 3 passengers" }, { passenger: "example", pax: "3", private_note: "Airport run\nfor ms example, 3 passengers" });
has({ title: "Example family 305-555-0133", text: "Pick up: 100 Example Ave\nDrop off: FLL", place: "Lobby" }, { passenger: "Example family", phone: "305-555-0133", pickup: "100 Example Ave", dropoff: "FLL", private_note: "Lobby" });
has({}, { passenger: "Ms. Example", phone: "", pickup: "", dropoff: "", pax: "1", private_note: "" });
console.log("event FAILS 0");
