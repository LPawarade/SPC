// refrigerator/exportExcel.ts — Excel export for Refrigerator Trend
import type { TempRecord, TempSpec } from "@/app/lib/offlineTypes";
import { getTempStatus } from "@/app/lib/offlineTypes";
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

export async function exportTrendExcel(
  records: TempRecord[],
  spec: TempSpec,
  month: string,
) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "SPC System";
  wb.created = new Date();
  const ws = wb.addWorksheet("Refrigerator Trend", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true },
    views: [{ state: "normal", showGridLines: false }],
  });
  ws.columns = [
    { width: 14 },
    { width: 10 },
    { width: 12 },
    { width: 12 },
    { width: 16 },
  ];

  writeReportHeader(ws, "REFRIGERATOR TEMPERATURE TREND REPORT", "E");

  writeMetaRows(ws, [
    ["Process", spec.process],
    ["M/C No", spec.machineNo],
    ["Period", formatMonthDisplay(month)],
    ["USL", `${spec.max} ${spec.unit}`],
    ["UCL", `${spec.ucl} ${spec.unit}`],
    ["CL", `${spec.cl} ${spec.unit}`],
    ["LCL", `${spec.lcl} ${spec.unit}`],
    ["LSL", `${spec.min} ${spec.unit}`],
  ]);

  writeColumnHeaders(ws, [
    "Date",
    "Time",
    `Temp (${spec.unit})`,
    "Judgement",
    "Status",
  ]);

  records.forEach((rec, idx) => {
    const st = getTempStatus(rec.temp, spec);
    const rNum = idx + 12;
    const row = ws.getRow(rNum);
    row.height = 15;
    const bg = getRowBgArgb(st, idx);
    const vals = [
      rec.date,
      rec.time,
      rec.temp,
      rec.judgement,
      st.toUpperCase(),
    ];
    ["A", "B", "C", "D", "E"].forEach((col, i) => {
      const c = ws.getCell(`${col}${rNum}`);
      c.value = vals[i];
      c.fill = excelFill(bg);
      c.font = excelFont(i === 4 ? getStatusArgb(st) : "FF0F172A", i === 4);
      c.alignment = {
        horizontal: i >= 2 ? "center" : "left",
        vertical: "middle",
      };
    });
  });

  await downloadWorkbook(
    wb,
    `Refrigerator_Trend_${spec.machineNo}_${month}.xlsx`,
  );
}
