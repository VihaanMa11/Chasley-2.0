import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { needsSetup } from "../actions";
import { SetupForm } from "./setup-form";

export const metadata: Metadata = { title: "Set up your workspace" };

export default async function SetupPage() {
  await connection(); // always render at request time (reads the database)
  if (!(await needsSetup())) redirect("/login");
  return <SetupForm timezones={Intl.supportedValuesOf("timeZone")} />;
}
