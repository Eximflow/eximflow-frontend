import "@/components/print/print.css";
import { HoldGate } from "@/components/shell/hold-gate";

/**
 * Print surfaces (group U): no shell, nothing but the document and a slim toolbar that hides itself on paper.
 * Every page prints 1:1 on A4 or Letter (`@page` is set by the preview for the chosen paper).
 */
export default function PrintLayout({ children }: LayoutProps<"/">) {
  return (
    <HoldGate>
      <div className="pr-canvas min-h-dvh bg-canvas">{children}</div>
    </HoldGate>
  );
}
