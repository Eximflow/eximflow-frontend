"use client";

/** The returns strings live in the sales catalogue (`messages/en/sales.json`, `returns.*`). */
import { useT } from "@/lib/i18n";

export const useReturnsT = () => useT("sales");
export type ReturnsT = ReturnType<typeof useReturnsT>;
