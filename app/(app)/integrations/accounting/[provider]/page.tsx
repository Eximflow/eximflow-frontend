import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccountingScreen } from "@/components/integrations/accounting-screen";
import { isAccountingProvider, providerLabel } from "@/lib/api/accounting/logic";

export async function generateMetadata(props: PageProps<"/integrations/accounting/[provider]">): Promise<Metadata> {
  const { provider } = await props.params;
  return { title: providerLabel(provider) };
}

/** QuickBooks Online, Xero and Zoho Books: connect, map, watch the sync log. Any other name is a 404. */
export default async function Page(props: PageProps<"/integrations/accounting/[provider]">) {
  const { provider } = await props.params;
  if (!isAccountingProvider(provider)) notFound();
  return <AccountingScreen provider={provider} />;
}
