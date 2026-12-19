"use client";

import { ThemeProvider as NextThemes } from "next-themes";

// next-themes renders an inline <script> that sets the theme before first paint. It only needs to run in the
// server HTML; on the client React warns about any executable <script>, so mark it as a data block there.
const clientScriptProps = typeof window === "undefined" ? undefined : { type: "application/json" };

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemes attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange scriptProps={clientScriptProps}>
      {children}
    </NextThemes>
  );
}
