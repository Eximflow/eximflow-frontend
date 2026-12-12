"use client";

/** Reference data the packing screens check against (units, package and container types), from lib/api/reference. */
import { useMemo } from "react";
import { useContainerTypes, useUnits } from "@/lib/api/reference";
import { packageReference, usePackageTypeOptions } from "@/lib/api/master-lists/package-options";
import { UnitConverter, unitFacts, type ProductUnitsRead, type UnitRead } from "@/lib/api/products";

function asArray<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  const items = (data as { items?: unknown } | undefined)?.items;
  return Array.isArray(items) ? (items as T[]) : [];
}

// custom package types and places
/** `stored`: package codes the packing already holds (an archived custom type stays valid on it). */
export function useUnitReference(stored: readonly (string | null | undefined)[] = []) {
  const units = useUnits();
  const packages = usePackageTypeOptions();
  const storedKey = stored.filter(Boolean).join("|");
  const containers = useContainerTypes();
  return useMemo(() => {
    const unitList = asArray<UnitRead>(units.data);
    const packageList = packageReference(packages.standard, packages.custom, storedKey ? storedKey.split("|") : []);
    const containerList = asArray<{ code: string; description: string }>(containers.data);
    return {
      loading: units.isLoading || packages.loading || containers.isLoading,
      units: unitList,
      facts: unitFacts(unitList),
      packageTypes: new Set(packageList.map((p) => p.code)),
      packageName: (code: string) => packageList.find((p) => p.code === code)?.name ?? packages.custom.find((e) => e.code === code)?.name ?? code,
      containerTypes: new Set(containerList.map((c) => c.code)),
      containerName: (code: string) => containerList.find((c) => c.code === code)?.description ?? code,
      unitName: (code: string) => unitList.find((u) => u.code === code)?.name ?? code,
    };
  }, [units.data, packages.standard, packages.custom, packages.loading, containers.data, units.isLoading, containers.isLoading, storedKey]);
}

/** The product's unit converter from its saved conversions and the reference facts. */
export function converterFor(units: ProductUnitsRead | undefined, facts: ReturnType<typeof unitFacts>, base: string): UnitConverter {
  return UnitConverter.of(units?.base_unit ?? base, (units?.conversions ?? []).map((c) => ({ unit: c.unit, factor: c.factor })), facts);
}
