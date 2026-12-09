"use client";

// SHP-03e / PRN-19 Print labels: one label per package or pallet, labels per A4 page or a 100x150 mm thermal label,
// an optional package range. Previews the compose PDF and drafts the LABELS document. Nothing is sent.
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMe } from "@/lib/api/me";
import { useDocumentPreview, useGenerateDocument, type GenerateRequest } from "@/lib/api/documents";
import { HtmlSheet } from "@/components/documents/shared";
import { Button, Dialog, Segmented, TextInput, useToast } from "@/components/ui";
import { IconAlert } from "@/components/ui/icons";
import { errorCode, useOpsErrorText, useOpsT } from "./shared";

export type LabelsPer = "package" | "pallet";
export type LabelsPageSize = "A4" | "100x150mm";
export type LabelsPerPage = 1 | 2 | 4 | 6 | 8;
export interface LabelsChoice {
  per: LabelsPer;
  pageSize: LabelsPageSize;
  perPage: LabelsPerPage;
  range: string;
}

export const DEFAULT_LABELS_CHOICE: LabelsChoice = { per: "package", pageSize: "A4", perPage: 4, range: "" };
const PER_PAGE: LabelsPerPage[] = [1, 2, 4, 6, 8];

const storageKey = (workspaceId: string) => `ef.labels.choice.${workspaceId}`;

/** The last choice made in this workspace (this browser). Anything unreadable falls back to the defaults. */
export function readLabelsChoice(workspaceId: string): LabelsChoice {
  try {
    const raw = JSON.parse(window.localStorage.getItem(storageKey(workspaceId)) ?? "null") as Partial<LabelsChoice> | null;
    if (!raw) return DEFAULT_LABELS_CHOICE;
    return {
      per: raw.per === "pallet" ? "pallet" : "package",
      pageSize: raw.pageSize === "100x150mm" ? "100x150mm" : "A4",
      perPage: PER_PAGE.includes(raw.perPage as LabelsPerPage) ? (raw.perPage as LabelsPerPage) : 4,
      range: typeof raw.range === "string" ? raw.range : "",
    };
  } catch {
    return DEFAULT_LABELS_CHOICE;
  }
}

export function saveLabelsChoice(workspaceId: string, choice: LabelsChoice) {
  try {
    window.localStorage.setItem(storageKey(workspaceId), JSON.stringify(choice));
  } catch {
    /* private mode: the choice just isn't remembered */
  }
}

/** The `generate_document` / `preview_document` body for LABELS. */
export function labelsRequest(shipmentId: string, c: LabelsChoice): GenerateRequest {
  const range = c.range.trim();
  return {
    type: "LABELS",
    shipment_id: shipmentId,
    ai_assist: false,
    options: { per: c.per, page_size: c.pageSize, labels_per_page: c.pageSize === "A4" ? c.perPage : 1, ...(range ? { package_range: range } : {}) },
  };
}

export function LabelsDialog({ open, onClose, shipmentId }: { open: boolean; onClose: () => void; shipmentId: string }) {
  const t = useOpsT();
  const router = useRouter();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const generate = useGenerateDocument();
  const workspaceId = useMe().data?.tenant.id ?? "workspace";
  const [choice, setChoice] = useState<LabelsChoice>(DEFAULT_LABELS_CHOICE);
  const [previewing, setPreviewing] = useState<GenerateRequest | null>(null);
  const [problem, setProblem] = useState<unknown>(null);

  // The last choice for this workspace, each time the dialog opens.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setChoice(readLabelsChoice(workspaceId));
      setPreviewing(null);
      setProblem(null);
    }
  }

  const request = useMemo(() => labelsRequest(shipmentId, choice), [shipmentId, choice]);
  const change = (patch: Partial<LabelsChoice>) => {
    setChoice((c) => ({ ...c, ...patch }));
    setPreviewing(null);
    setProblem(null);
  };

  const preview = useDocumentPreview(previewing, { enabled: open && !!previewing });
  const failure = problem ?? preview.error;
  const failureText = (e: unknown) => {
    const code = errorCode(e);
    if (code === "no_packing_list") return t("labels.error.no_packing_list");
    if (code === "labels_too_many") return t("labels.error.labels_too_many");
    if (code === "package_range_invalid") return t("labels.error.package_range_invalid");
    return errorText(e);
  };

  const draft = async () => {
    setProblem(null);
    try {
      saveLabelsChoice(workspaceId, choice);
      const gen = await generate.mutateAsync(request);
      toast(t("labels.done", { number: gen.doc_number }), { tone: "ok" });
      onClose();
      router.push(`/documents/${gen.document_id}/edit`);
    } catch (e) {
      setProblem(e);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      dismissible={!generate.isPending}
      title={t("labels.title")}
      description={t("labels.description")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={generate.isPending}>
            {t("labels.cancel")}
          </Button>
          <Button variant="secondary" onClick={() => { saveLabelsChoice(workspaceId, choice); setProblem(null); setPreviewing(request); }} loading={preview.isFetching}>
            {t("labels.preview")}
          </Button>
          <Button variant="primary" onClick={draft} loading={generate.isPending}>
            {t("labels.submit")}
          </Button>
        </>
      }
    >
      <div className="grid min-h-0 gap-5 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <form
          noValidate
          className="flex min-w-0 flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void draft();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{t("labels.per")}</span>
            <Segmented<LabelsPer>
              label={t("labels.per")}
              value={choice.per}
              onChange={(per) => change({ per })}
              items={[
                { key: "package", label: t("labels.perPackage") },
                { key: "pallet", label: t("labels.perPallet") },
              ]}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{t("labels.pageSize")}</span>
            <Segmented<LabelsPageSize>
              label={t("labels.pageSize")}
              value={choice.pageSize}
              onChange={(pageSize) => change({ pageSize })}
              items={[
                { key: "A4", label: t("labels.sizeA4") },
                { key: "100x150mm", label: t("labels.sizeThermal") },
              ]}
            />
          </div>
          {choice.pageSize === "A4" && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink-2">{t("labels.perPage")}</span>
              <Segmented<`${LabelsPerPage}`>
                label={t("labels.perPage")}
                value={`${choice.perPage}`}
                onChange={(k) => change({ perPage: Number(k) as LabelsPerPage })}
                items={PER_PAGE.map((n) => ({ key: `${n}` as `${LabelsPerPage}`, label: `${n}` }))}
              />
            </div>
          )}
          <TextInput label={t("labels.range")} value={choice.range} onChange={(range) => change({ range })} placeholder="1-20" hint={t("labels.rangeHint")} />

          {failure != null && (
            <div role="alert" className="flex flex-col gap-1 rounded-card border border-block-line bg-block-tint px-3.5 py-3 text-[13px] text-block-ink">
              <span className="flex items-center gap-2 font-medium">
                <IconAlert size={14} />
                {t("labels.failedTitle")}
              </span>
              <span className="leading-[18px]">{failureText(failure)}</span>
            </div>
          )}
        </form>

        <aside aria-label={t("labels.previewLabel")} className="flex min-w-0 flex-col gap-2">
          <span className="eyebrow">{t("labels.previewLabel")}</span>
          <div className="overflow-hidden rounded-card border border-hairline bg-sunken p-3">
            {previewing && !failure ? (
              <HtmlSheet html={preview.data} title={t("labels.previewLabel")} loading={preview.isFetching} stale={preview.isFetching} error={null} toolbar={false} />
            ) : (
              <div className="flex aspect-[794/1123] items-center justify-center rounded-[2px] bg-paper px-6 text-center text-[12.5px] text-ink-4 ring-1 ring-hairline">{t("labels.previewEmpty")}</div>
            )}
          </div>
        </aside>
      </div>
    </Dialog>
  );
}
