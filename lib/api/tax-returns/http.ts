/** Tax-return uploads and the GSTR-1 match over the typed operations. */
import { callOp, callOpWithMeta } from "@/lib/api/core/ops";
import type { TaxReturnsApi } from "./api";
import { GSTR1_KIND } from "./api";

export const taxReturnsHttp: TaxReturnsApi = {
  check: (query) => callOp("get_tax_return_check", { query }),
  uploads: (query) => callOp("list_tax_return_uploads", { query }),
  lines: (uploadId, query) => callOp("list_tax_return_lines", { path: { upload_id: uploadId }, query }),
  upload: async (file, kindCode = GSTR1_KIND) => {
    const form = new FormData();
    form.append("kind_code", kindCode);
    form.append("file", file, file.name ?? "gstr1.json");
    const res = await callOpWithMeta("upload_tax_return", { form });
    return { upload: res.data, alreadyCurrent: res.status === 200 };
  },
};
