import View from "./view";

// Rendered client-side after the browser session loads (demo auth lives in localStorage).
export const instant = false;

export default async function Page({ searchParams }: {
  searchParams: Promise<{ parent?: string | string[] }>;
}) {
  const { parent } = await searchParams;
  return <View initialParentId={typeof parent === "string" ? parent : undefined} />;
}
