import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { ApiKeysScreen } from "@/components/settings/api-keys/api-keys-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("api-keys");
  return { title: t("tableLabel") };
}

export default function Page() {
  return <ApiKeysScreen />;
}
