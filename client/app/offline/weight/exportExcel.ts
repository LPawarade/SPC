// weight/exportExcel.ts — Excel export for Weight (I-MR)
import type { WeightRecord, WeightSpec } from "@/app/lib/offlineTypes";
import { formatMonthDisplay } from "@/app/lib/offlineUtils";
import {
  excelFill,
  excelFont,
  writeReportHeader,
  writeMetaRows,
  writeColumnHeaders,
  getRowBgArgb,
  getStatusArgb,
  downloadWorkbook,
} from "@/app/lib/excelBuilder";
import { getIStatus } from "./types";

export async function exportWeightExcel(
  records: WeightRecord[],
  spec: WeightSpec,
  cpk: number,
  avgI: number,
  avgMR: number,
  month: string,
  shift: string,
) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "SPC System";
  wb.created = new Date();
  const ws = wb.addWorksheet("I-MR Report", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true },
    views: [{ state: "normal", showGridLines: false }],
  });
  ws.columns = [
    { width: 12 }, { width: 8 }, { width: 10 }, { width: 10 }, { width: 12 },
    { width: 10 }, { width: 10 }, { width: 12 }, { width: 10 },
  ];

  writeReportHeader(ws, `I-MR CONTROL CHART -- ${spec.parameter.toUpperCase()}`, "I");

  writeMetaRows(ws, [
    ["Product", spec.product],
    ["Parameter", spec.parameter],
    ["Model", spec.model],
    ["MC No", spec.mcNo],
    ["Period", formatMonthDisplay(month)],
    ["Shift", shift || "All"],
    ["Sampling", spec.frequency],
    ["UCL", String(spec.ucl)],
  ]);

  const metaRight: [string, string | number][] = [
    ["CL", spec.cl ?? "—"],
    ["LCL", spec.lcl ?? "—"],
    ["MR-UCL", spec.mrUcl],
    ["MR-CL", spec.mrCl],
    ["CPK", cpk.toFixed(2)],
    ["Avg I", avgI.toFixed(3)],
    ["Avg MR", avgMR.toFixed(3)],
  ];
  metaRight.forEach(([label, value], i) => {
    const row = ws.getRow(i + 2);
    row.getCell(5).value = label;
    row.getCell(5).font = excelFont("FF64748B", true);
    row.getCell(6).value = value;
    row.getCell(6).font = excelFont("FF0F172A");
    row.height = 16;
  });

  writeColumnHeaders(ws, ["Date", "Shift", "Time", "MR", "Lot", "smpl", "Value", "Judge", "Status"]);

  records.forEach((rec, idx) => {
    const st = getIStatus(rec.value, spec);
    const rNum = idx + 12;
    const row = ws.getRow(rNum);
    row.height = 15;
    const bg = getRowBgArgb(st, idx);
    const vals = [rec.date, rec.shift, rec.time, rec.mr, rec.lot, rec.smpl, rec.value, rec.judgement, st.toUpperCase()];
    vals.forEach((v, i) => {
      const cell = ws.getCell(rNum, i + 1);
      cell.value = v;
      cell.fill = excelFill(bg);
      cell.font = excelFont(i === 8 ? getStatusArgb(st) : "FF0F172A", i === 8);
      cell.alignment = { horizontal: i >= 3 ? "center" : "left", vertical: "middle" };
      if (i === 3 || i === 6) cell.numFmt = "0.000";
    });
  });

  const fileNamePrefix = spec.parameter.replace(/\s+/g, "");
  await downloadWorkbook(wb, `${fileNamePrefix}_${month}_${shift || "ALL"}.xlsx`);
}
