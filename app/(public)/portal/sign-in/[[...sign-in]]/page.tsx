// POR-02…06 portal sign-in for outside people (#95): Clerk's sign-in, then back to the portal.
import type { Metadata } from "next";
import { Suspense } from "react";
import { getT } from "@/lib/i18n/server";
import { PortalSignInScreen } from "@/components/portals/portal-sign-in";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("portals");
  return { title: t("portal.signIn.title"), robots: { index: false, follow: false } };
}

export default function Page() {
  return (
    <Suspense>
      <PortalSignInScreen />
    </Suspense>
  );
}
