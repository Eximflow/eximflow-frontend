import { useAddresses } from "@/lib/api/parties/hooks";
import { ADDRESS_KINDS, addressLines } from "@/lib/api/parties/logic";

/** Match the document loader's default-first, registered-before-billing preference. */
export function useQuoteAddress(customerId: string | null | undefined) {
  const addresses = useAddresses(customerId);
  const rows = addresses.data ?? [];
  const defaults = rows.filter((a) => a.is_default);
  const [address] = [...(defaults.length ? defaults : rows)].sort(
    (a, b) => ADDRESS_KINDS.indexOf(a.kind) - ADDRESS_KINDS.indexOf(b.kind) || a.id.localeCompare(b.id),
  );
  return {
    lines: address ? addressLines(address) : [],
    country: address?.country,
    missing: !customerId || (addresses.isSuccess && !address?.line1?.trim()),
  };
}
