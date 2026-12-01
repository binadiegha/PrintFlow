// GS1 Application Identifiers: dictionary, validation, check digits and composition
// into barcode data. bwip-js (BWIPP) performs the final GS1 lint when rendering,
// so this module focuses on helping people enter correct data.

export interface AiDef {
  ai: string; // e.g. "01", or "310" for families whose 4th digit is the decimal position
  title: string;
  format: string; // GS1 notation: N14, X..20, N3+N..15
  check?: boolean; // last digit is a mod-10 check digit
  date?: boolean; // YYMMDD
  decimals?: boolean; // 4th AI digit = implied decimal places (310n etc.)
}

// Common AIs from the GS1 General Specifications (section 3).
export const AIS: AiDef[] = [
  { ai: "00", title: "SSCC (Serial Shipping Container Code)", format: "N18", check: true },
  { ai: "01", title: "GTIN", format: "N14", check: true },
  { ai: "02", title: "GTIN of contained trade items", format: "N14", check: true },
  { ai: "10", title: "Batch or lot number", format: "X..20" },
  { ai: "11", title: "Production date", format: "N6", date: true },
  { ai: "12", title: "Due date", format: "N6", date: true },
  { ai: "13", title: "Packaging date", format: "N6", date: true },
  { ai: "15", title: "Best before date", format: "N6", date: true },
  { ai: "16", title: "Sell by date", format: "N6", date: true },
  { ai: "17", title: "Expiration date", format: "N6", date: true },
  { ai: "20", title: "Internal product variant", format: "N2" },
  { ai: "21", title: "Serial number", format: "X..20" },
  { ai: "22", title: "Consumer product variant", format: "X..20" },
  { ai: "235", title: "Third-party controlled serialised extension (TPX)", format: "X..28" },
  { ai: "240", title: "Additional product identification", format: "X..30" },
  { ai: "241", title: "Customer part number", format: "X..30" },
  { ai: "242", title: "Made-to-order variation number", format: "N..6" },
  { ai: "243", title: "Packaging component number", format: "X..20" },
  { ai: "250", title: "Secondary serial number", format: "X..30" },
  { ai: "251", title: "Reference to source entity", format: "X..30" },
  { ai: "253", title: "Global Document Type Identifier (GDTI)", format: "N13+X..17" },
  { ai: "254", title: "GLN extension component", format: "X..20" },
  { ai: "255", title: "Global Coupon Number (GCN)", format: "N13+N..12" },
  { ai: "30", title: "Variable count of items", format: "N..8" },
  { ai: "310", title: "Net weight (kg)", format: "N6", decimals: true },
  { ai: "311", title: "Length (m)", format: "N6", decimals: true },
  { ai: "312", title: "Width / diameter (m)", format: "N6", decimals: true },
  { ai: "313", title: "Depth / thickness / height (m)", format: "N6", decimals: true },
  { ai: "314", title: "Area (m²)", format: "N6", decimals: true },
  { ai: "315", title: "Net volume (l)", format: "N6", decimals: true },
  { ai: "316", title: "Net volume (m³)", format: "N6", decimals: true },
  { ai: "320", title: "Net weight (lb)", format: "N6", decimals: true },
  { ai: "330", title: "Logistic gross weight (kg)", format: "N6", decimals: true },
  { ai: "331", title: "Logistic length (m)", format: "N6", decimals: true },
  { ai: "332", title: "Logistic width (m)", format: "N6", decimals: true },
  { ai: "333", title: "Logistic height (m)", format: "N6", decimals: true },
  { ai: "334", title: "Logistic area (m²)", format: "N6", decimals: true },
  { ai: "335", title: "Logistic volume (l)", format: "N6", decimals: true },
  { ai: "336", title: "Logistic volume (m³)", format: "N6", decimals: true },
  { ai: "37", title: "Count of trade items contained", format: "N..8" },
  { ai: "390", title: "Amount payable (local currency)", format: "N..15", decimals: true },
  { ai: "391", title: "Amount payable with ISO currency", format: "N3+N..15", decimals: true },
  { ai: "392", title: "Amount payable, single item", format: "N..15", decimals: true },
  { ai: "393", title: "Amount payable, single item, ISO currency", format: "N3+N..15", decimals: true },
  { ai: "394", title: "Percentage discount of a coupon", format: "N4", decimals: true },
  { ai: "400", title: "Customer's purchase order number", format: "X..30" },
  { ai: "401", title: "Global Identification Number for Consignment (GINC)", format: "X..30" },
  { ai: "402", title: "Global Shipment Identification Number (GSIN)", format: "N17", check: true },
  { ai: "403", title: "Routing code", format: "X..30" },
  { ai: "410", title: "Ship to – deliver to GLN", format: "N13", check: true },
  { ai: "411", title: "Bill to – invoice to GLN", format: "N13", check: true },
  { ai: "412", title: "Purchased from GLN", format: "N13", check: true },
  { ai: "413", title: "Ship for – deliver for – forward to GLN", format: "N13", check: true },
  { ai: "414", title: "Identification of a physical location (GLN)", format: "N13", check: true },
  { ai: "415", title: "GLN of the invoicing party", format: "N13", check: true },
  { ai: "416", title: "GLN of the production or service location", format: "N13", check: true },
  { ai: "417", title: "Party GLN", format: "N13", check: true },
  { ai: "420", title: "Ship to postal code (single postal authority)", format: "X..20" },
  { ai: "421", title: "Ship to postal code with ISO country code", format: "N3+X..9" },
  { ai: "422", title: "Country of origin", format: "N3" },
  { ai: "423", title: "Country of initial processing", format: "N3+N..12" },
  { ai: "424", title: "Country of processing", format: "N3" },
  { ai: "425", title: "Country of disassembly", format: "N3+N..12" },
  { ai: "426", title: "Country covering full process chain", format: "N3" },
  { ai: "427", title: "Country subdivision of origin", format: "X..3" },
  { ai: "7001", title: "NATO Stock Number (NSN)", format: "N13" },
  { ai: "7002", title: "UN/ECE meat carcasses and cuts classification", format: "X..30" },
  { ai: "7003", title: "Expiration date and time", format: "N10" },
  { ai: "7004", title: "Active potency", format: "N..4" },
  { ai: "7005", title: "Catch area", format: "X..12" },
  { ai: "7006", title: "First freeze date", format: "N6", date: true },
  { ai: "7007", title: "Harvest date", format: "N6..12" },
  { ai: "7008", title: "Species for fishery purposes", format: "X..3" },
  { ai: "7009", title: "Fishing gear type", format: "X..10" },
  { ai: "7010", title: "Production method", format: "X..2" },
  { ai: "7011", title: "Test by date", format: "N6..10" },
  { ai: "7020", title: "Refurbishment lot ID", format: "X..20" },
  { ai: "7021", title: "Functional status", format: "X..20" },
  { ai: "7022", title: "Revision status", format: "X..20" },
  { ai: "7023", title: "GIAI of an assembly", format: "X..30" },
  { ai: "7240", title: "Protocol ID", format: "X..20" },
  { ai: "8001", title: "Roll products (width, length, core diameter, direction, splices)", format: "N14" },
  { ai: "8002", title: "Cellular mobile telephone identifier", format: "X..20" },
  { ai: "8003", title: "Global Returnable Asset Identifier (GRAI)", format: "N14+X..16" },
  { ai: "8004", title: "Global Individual Asset Identifier (GIAI)", format: "X..30" },
  { ai: "8005", title: "Price per unit of measure", format: "N6" },
  { ai: "8006", title: "Identification of an individual trade item piece (ITIP)", format: "N14+N2+N2" },
  { ai: "8007", title: "International Bank Account Number (IBAN)", format: "X..34" },
  { ai: "8008", title: "Date and time of production", format: "N8+N..4" },
  { ai: "8009", title: "Optically readable sensor indicator", format: "X..50" },
  { ai: "8010", title: "Component/Part Identifier (CPID)", format: "Y..30" },
  { ai: "8011", title: "CPID serial number", format: "N..12" },
  { ai: "8012", title: "Software version", format: "X..20" },
  { ai: "8013", title: "Global Model Number (GMN)", format: "X..25" },
  { ai: "8017", title: "GSRN – provider", format: "N18", check: true },
  { ai: "8018", title: "GSRN – recipient", format: "N18", check: true },
  { ai: "8019", title: "Service Relation Instance Number (SRIN)", format: "N..10" },
  { ai: "8020", title: "Payment slip reference number", format: "X..25" },
  { ai: "8026", title: "ITIP of contained trade items", format: "N14+N2+N2" },
  { ai: "8200", title: "Extended packaging URL", format: "X..70" },
  { ai: "90", title: "Information mutually agreed between trading partners", format: "X..30" },
  ...["91", "92", "93", "94", "95", "96", "97", "98", "99"].map((ai) => ({ ai, title: "Company internal information", format: "X..90" })),
];

const byAi = new Map(AIS.map((a) => [a.ai, a]));

/** Resolves a concrete AI such as "3103" to its definition (family "310"). */
export function aiDef(ai: string): AiDef | undefined {
  return byAi.get(ai) ?? (ai.length === 4 ? byAi.get(ai.slice(0, 3)) : undefined);
}

/** AIs that are always fixed length, so no FNC1 separator is needed after them (GS1 GenSpecs table 7.8.5). */
const PREDEFINED_PREFIXES = ["00", "01", "02", "03", "04", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "31", "32", "33", "34", "35", "36", "41"];
export const isPredefinedLength = (ai: string) => PREDEFINED_PREFIXES.includes(ai.slice(0, 2));

export function gs1CheckDigit(digits: string): number {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const d = Number(digits[digits.length - 1 - i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

// GS1 AI encodable character set 82 (and set 39 for "Y").
const CSET82 = /^[!"%&'()*+,\-./0-9:;<=>?A-Z_a-z]*$/;
const CSET39 = /^[#\-/0-9A-Z]*$/;

interface Part { type: "N" | "X" | "Y"; min: number; max: number }

function parseFormat(format: string): Part[] {
  return format.split("+").map((p) => {
    const m = p.match(/^([NXY])(\d*)(?:\.\.(\d+))?$/)!;
    const type = m[1] as Part["type"];
    if (m[3]) return { type, min: m[2] ? Number(m[2]) : 1, max: Number(m[3]) };
    return { type, min: Number(m[2]), max: Number(m[2]) };
  });
}

export function lengthRange(format: string): { min: number; max: number } {
  return parseFormat(format).reduce((r, p) => ({ min: r.min + p.min, max: r.max + p.max }), { min: 0, max: 0 });
}

/** Adds a check digit when the value is exactly one digit short. */
export function withCheckDigit(def: AiDef | undefined, value: string): string {
  if (!def?.check) return value;
  const { max } = lengthRange(def.format);
  return /^\d+$/.test(value) && value.length === max - 1 ? value + gs1CheckDigit(value) : value;
}

/** Returns an error message, or null when the value is valid for the AI. */
export function validateAi(ai: string, value: string): string | null {
  const def = aiDef(ai);
  if (!def) return /^\d{2,4}$/.test(ai) ? null : "Unknown AI";
  if (!value) return "Value is empty";
  const parts = parseFormat(def.format);
  const { min, max } = lengthRange(def.format);
  if (value.length < min || value.length > max)
    return min === max ? `Must be ${min} characters` : `Must be ${min}–${max} characters`;
  // Fixed-length leading parts let us validate per part.
  let pos = 0;
  for (const p of parts) {
    const seg = p.min === p.max ? value.slice(pos, pos + p.max) : value.slice(pos);
    pos += seg.length;
    if (p.type === "N" && !/^\d*$/.test(seg)) return "Digits only";
    if (p.type === "X" && !CSET82.test(seg)) return "Contains characters not allowed in GS1 data";
    if (p.type === "Y" && !CSET39.test(seg)) return "Only 0-9, A-Z, #, - and / allowed";
  }
  if (def.check) {
    const body = value.slice(0, -1);
    if (gs1CheckDigit(body) !== Number(value.at(-1))) return `Check digit should be ${gs1CheckDigit(body)}`;
  }
  if (def.date) {
    const mm = Number(value.slice(2, 4));
    const dd = Number(value.slice(4, 6));
    if (mm < 1 || mm > 12 || dd > 31) return "Date must be YYMMDD (DD may be 00)";
  }
  return null;
}

/** "(01)09506000134352(17)251231" — the bracketed form bwip-js and ZPL mode D accept. */
export function composeBracketed(fields: { ai: string; value: string }[]): string {
  return fields.map((f) => `(${f.ai})${f.value}`).join("");
}

// GS1 Digital Link: primary keys and the qualifiers that may follow them in the path.
const DL_KEYS = ["01", "00", "414", "8003", "8004", "8017", "8018", "253", "255", "401", "402", "8006", "8013", "8010"];
const DL_QUALIFIERS = ["22", "10", "21", "254", "235", "7040", "8011", "8019"];

export function composeDigitalLink(domain: string, fields: { ai: string; value: string }[]): string {
  const key = fields.find((f) => DL_KEYS.includes(f.ai));
  if (!key) throw new Error("Digital Link needs a primary key AI such as (01) GTIN or (00) SSCC.");
  const base = (domain || "https://id.gs1.org").replace(/\/+$/, "");
  const enc = (v: string) => encodeURIComponent(v);
  const path = [`/${key.ai}/${enc(key.value)}`];
  for (const q of DL_QUALIFIERS) {
    const f = fields.find((x) => x.ai === q);
    if (f) path.push(`/${q}/${enc(f.value)}`);
  }
  const used = new Set([key.ai, ...DL_QUALIFIERS]);
  const query = fields.filter((f) => !used.has(f.ai)).map((f) => `${f.ai}=${enc(f.value)}`);
  return base + path.join("") + (query.length ? `?${query.join("&")}` : "");
}

/** Example values so the editor can preview a valid symbol before real data is linked. */
export function sampleValue(ai: string): string {
  const def = aiDef(ai);
  if (!def) return "1";
  if (ai === "01" || ai === "02") return "09506000134352";
  if (ai === "00") return "106141411234567897";
  if (def.check) {
    const { max } = lengthRange(def.format);
    const body = "5".repeat(max - 1);
    return body + gs1CheckDigit(body);
  }
  if (def.date) return "261231";
  const parts = parseFormat(def.format);
  return parts.map((p) => (p.type === "N" ? "1".repeat(Math.max(1, p.min)) : "ABC123".slice(0, Math.max(1, Math.min(p.max, 6))))).join("");
}
