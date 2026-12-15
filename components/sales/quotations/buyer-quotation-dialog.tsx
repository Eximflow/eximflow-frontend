"use client";

import { useParty } from "@/lib/api/parties/hooks";
import { isCustomer } from "@/lib/api/parties/logic";
import { NewQuotationDialog } from "./new-quotation-dialog";

/** Only the party shortcut needs a buyer lookup. Keep normal keyboard creation synchronous. */
export default function BuyerQuotationDialog({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const source = useParty(customerId);
  if (source.isLoading) return null;
  const buyer = source.data && isCustomer(source.data) ? source.data : undefined;
  return <NewQuotationDialog open initialBuyer={buyer} onClose={onClose} />;
}
