import { ZodError } from "zod";
import { ActionError } from "@/server/actor";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };

/** Run a server action body and turn expected failures into a message for the UI. */
export async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof ActionError) return { ok: false, error: e.message };
    if (e instanceof ZodError) {
      const first = e.issues[0];
      return { ok: false, error: first ? `${first.path.join(".") || "Input"}: ${first.message}` : "Invalid input." };
    }
    // Next.js uses thrown errors for redirect()/notFound(): let those through
    if (e && typeof e === "object" && "digest" in e) throw e;
    console.error(e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
