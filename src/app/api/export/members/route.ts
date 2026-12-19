import Papa from "papaparse";
import { NextResponse, type NextRequest } from "next/server";
import { MEMBER_FIELDS, MEMBER_HEADER, TEMPLATE_ROWS } from "@/components/team/member-csv";
import { getCurrent } from "@/lib/current";
import { canExportMembers, listMembers, membersToCsvRows, parseMemberFilters } from "@/server/team";

function csvResponse(rows: string[][], filename: string) {
  // BOM so spreadsheet apps read UTF-8 names correctly
  const body = "﻿" + Papa.unparse(rows, { newline: "\r\n" });
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(req: NextRequest) {
  const cur = await getCurrent();
  if (!cur) return new NextResponse("Sign in again.", { status: 401 });
  const sp = req.nextUrl.searchParams;

  if (sp.get("template") === "1") {
    return csvResponse(
      [MEMBER_FIELDS.map((f) => MEMBER_HEADER[f]), ...TEMPLATE_ROWS.map((r) => MEMBER_FIELDS.map((f) => r[f] ?? ""))],
      "members-template.csv",
    );
  }

  if (!canExportMembers(cur)) return new NextResponse("You don't have permission to export members.", { status: 403 });
  const rows = await listMembers(cur, parseMemberFilters(Object.fromEntries(sp.entries())));
  const day = new Date().toISOString().slice(0, 10);
  return csvResponse(membersToCsvRows(rows), `members-${day}.csv`);
}
