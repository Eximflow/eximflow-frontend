import { useT } from "@/lib/i18n";

export const useGovT = () => useT("gov-files");
export type GovT = ReturnType<typeof useGovT>;
