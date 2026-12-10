import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { WebhooksScreen } from "@/components/settings/webhooks/webhooks-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("webhooks");
  return { title: t("tableLabel") };
}

export default function Page() {
  return <WebhooksScreen />;
}
