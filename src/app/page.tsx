import { redirect } from "next/navigation";
import { getCurrent } from "@/lib/current";

export default async function Home() {
  redirect((await getCurrent()) ? "/dashboard" : "/login");
}
