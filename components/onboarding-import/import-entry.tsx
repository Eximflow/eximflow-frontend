"use client";

// The way in from onboarding's import step (ONB-04) and Settings > Data (IMX-01); hidden without `master:write`.
import Link from "next/link";
import { usePermissions } from "@/lib/permissions";
import { IconArrowRight, IconUpload } from "@/components/ui/icons";
import { BATCHES_HREF } from "@/lib/api/onboarding-import";
import { useOiT } from "./reasons";

export function OnboardingImportEntry({ variant = "card" }: { variant?: "card" | "link" }) {
  const { tx } = useOiT();
  const { permissions } = usePermissions();
  if (!permissions.includes("master:write")) return null;
  if (variant === "link")
    return (
      <Link href={BATCHES_HREF} className="inline-flex h-8 items-center gap-1.5 rounded-control px-2.5 text-[12.5px] font-medium text-action hover:bg-subtle touch:h-11 max-md:min-h-11">
        <IconUpload size={13} />
        {tx("entry.title")}
      </Link>
    );
  return (
    <Link href={BATCHES_HREF} className="group flex flex-col gap-2 rounded-card border border-hairline bg-panel p-4 shadow-raise transition-[border-color,transform] duration-200 hover:-translate-y-px hover:border-line">
      <span className="flex size-9 items-center justify-center rounded-control bg-subtle text-ink-3">
        <IconUpload size={16} />
      </span>
      <span className="text-[14px] font-semibold text-ink">{tx("entry.title")}</span>
      <span className="text-[12.5px] leading-[18px] text-ink-3">{tx("entry.body")}</span>
      <span className="mt-auto inline-flex items-center gap-1 text-[12.5px] font-medium text-action">
        {tx("entry.open")}
        <IconArrowRight size={12} className="transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100" />
      </span>
    </Link>
  );
}
