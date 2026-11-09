import { PlatformShell } from "@/components/layout/platform-shell";

/**
 * The session lives in the browser (localStorage) in the demo, so the shell
 * renders a loader on the server and the page only after hydration. Opt this
 * subtree out of instant-navigation validation; revisit once auth is cookie-based.
 */
export const instant = false;

export default function PlatformLayout({ children }: LayoutProps<"/platform">) {
  return <PlatformShell>{children}</PlatformShell>;
}
