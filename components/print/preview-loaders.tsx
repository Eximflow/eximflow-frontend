"use client";

import dynamic from "next/dynamic";

const loading = () => <div aria-busy="true" className="mx-auto h-[60vh] w-full max-w-[210mm] animate-pulse bg-subtle" />;

// A print URL uses one renderer. Keep the other document types out of its first load.
export const BankSubmissionPrint = dynamic(() => import("./bank-submission-print").then((m) => m.BankSubmissionPrint), { loading });
export const InvoicePrint = dynamic(() => import("./invoice-print").then((m) => m.InvoicePrint), { loading });
export const PrintPreviewScreen = dynamic(() => import("./print-preview-screen").then((m) => m.PrintPreviewScreen), { loading });
