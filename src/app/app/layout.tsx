import { WorkspaceShell } from "@/components/layout/workspace-shell";

/**
 * The session lives in the browser (localStorage) in the demo, so the shell
 * renders a loader on the server and the page only after hydration. Opt this
 * subtree out of instant-navigation validation; revisit once auth is cookie-based.
 */
export const instant = false;

export default function WorkspaceLayout({ children }: LayoutProps<"/app">) {
  return <WorkspaceShell>{children}</WorkspaceShell>;
}
