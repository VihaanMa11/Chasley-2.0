/**
 * Member CSV format, shared by the export route, the downloadable template and the upload dialog.
 * Plain TypeScript (no React, no server imports) so both sides can use it.
 */

export const MEMBER_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "countryCode",
  "phone",
  "role",
  "reportsTo",
  "taskAccess",
  "password",
] as const;
export type MemberField = (typeof MEMBER_FIELDS)[number];
export type MemberCsvRow = Partial<Record<MemberField, string>>;

export const MEMBER_HEADER: Record<MemberField, string> = {
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  countryCode: "Country code",
  phone: "Phone",
  role: "Role",
  reportsTo: "Reports to (email)",
  taskAccess: "Task access",
  password: "Password",
};

/** Header spellings we accept on upload (compared after lower-casing and dropping non-letters). */
const ALIASES: Record<string, MemberField> = {
  firstname: "firstName",
  first: "firstName",
  givenname: "firstName",
  lastname: "lastName",
  last: "lastName",
  surname: "lastName",
  email: "email",
  emailaddress: "email",
  emailid: "email",
  countrycode: "countryCode",
  code: "countryCode",
  phone: "phone",
  phonenumber: "phone",
  mobile: "phone",
  mobilenumber: "phone",
  role: "role",
  reportsto: "reportsTo",
  reportstoemail: "reportsTo",
  reportingmanager: "reportsTo",
  reportingmanageremail: "reportsTo",
  manager: "reportsTo",
  manageremail: "reportsTo",
  taskaccess: "taskAccess",
  access: "taskAccess",
  password: "password",
  initialpassword: "password",
};

export function fieldForHeader(header: string): MemberField | null {
  const k = header.toLowerCase().replace(/[^a-z]/g, "");
  return ALIASES[k] ?? null;
}

/** Turn parsed CSV records (keyed by the file's own headers) into member rows. */
export function toMemberRows(records: Record<string, unknown>[]): MemberCsvRow[] {
  return records.map((rec) => {
    const row: MemberCsvRow = {};
    let fullName = "";
    for (const [h, v] of Object.entries(rec)) {
      // values exported by us may carry a leading apostrophe (formula guard): strip it
      const val = String(v ?? "").trim().replace(/^'(?=[=+\-@])/, "");
      if (/^(full)?name$|^membername$/.test(h.toLowerCase().replace(/[^a-z]/g, ""))) {
        fullName ||= val;
        continue;
      }
      const f = fieldForHeader(h);
      if (!f || row[f]) continue;
      row[f] = val;
    }
    // a single "Name" column: split it into first and last name
    if (!row.firstName && fullName) {
      const [first, ...rest] = fullName.split(/\s+/);
      row.firstName = first;
      if (!row.lastName) row.lastName = rest.join(" ");
    }
    return row;
  });
}

/** Neutralise spreadsheet formulas (=, +, -, @ …) unless the value is just a number like +91. */
export function csvSafe(v: string | null | undefined): string {
  const s = v ?? "";
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d[\d\s]*$/.test(s)) return `'${s}`;
  return s;
}

export function parseYesNo(v: string | undefined, fallback: boolean): boolean | null {
  const s = (v ?? "").trim().toLowerCase();
  if (!s) return fallback;
  if (["yes", "y", "true", "1", "on", "both", "task", "only task app"].includes(s)) return true;
  if (["no", "n", "false", "0", "off", "none", "no access"].includes(s)) return false;
  return null;
}

export const TEMPLATE_ROWS: MemberCsvRow[] = [
  {
    firstName: "Priya",
    lastName: "Sharma",
    email: "priya.sharma@yourcompany.com",
    countryCode: "+91",
    phone: "9876543210",
    role: "Manager",
    reportsTo: "",
    taskAccess: "Yes",
    password: "",
  },
  {
    firstName: "Rahul",
    lastName: "Verma",
    email: "rahul.verma@yourcompany.com",
    countryCode: "+91",
    phone: "9123456780",
    role: "Team member",
    reportsTo: "priya.sharma@yourcompany.com",
    taskAccess: "Yes",
    password: "",
  },
];
