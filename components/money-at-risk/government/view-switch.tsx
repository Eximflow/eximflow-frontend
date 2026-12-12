"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { paramsForView, viewFromParams } from "@/lib/api/government-owed/logic";
import { Segmented } from "@/components/ui";
import { MoneyAtRiskScreen } from "../money-at-risk-screen";
import { GovernmentOwedScreen } from "./government-owed-screen";
import { useGovernmentT } from "./use-government-t";

/** "All money at risk" / "Owed by the government": sets or clears `?view=government` (the filters of the other view go). */
export function ViewSwitch() {
  const t = useGovernmentT();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const view = viewFromParams(params);
  return (
    <div data-view-switch="" className="mx-auto flex w-full max-w-[1480px] px-4 pt-3 md:px-7">
      <Segmented
        label={t("viewLabel")}
        value={view}
        onChange={(next) => {
          const qs = paramsForView(params, next);
          router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        }}
        items={[
          { key: "all", label: t("viewAll") },
          { key: "government", label: t("viewGovernment") },
        ]}
      />
    </div>
  );
}

/** The money-at-risk page: the switch, then #237's screen, or the government view when `?view=government`. */
export function MoneyAtRiskViews() {
  const view = viewFromParams(useSearchParams());
  return (
    <>
      <ViewSwitch />
      {view === "government" ? <GovernmentOwedScreen /> : <MoneyAtRiskScreen />}
    </>
  );
}
