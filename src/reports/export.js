/* Local OOXML result snapshot. No executable formulas or external relationships. */
globalThis.CNCAPExport = (() => {
  "use strict";
  const spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const docRel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRel = "http://schemas.openxmlformats.org/package/2006/relationships";
  const contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const encoder = new TextEncoder();
  const groups = {low_beam: "基础近光", high_beam: "远光", adb: "自适应远光", bonus: "加分项", penalty: "扣分项"};
  const sources = {ies: "IES 工程估算", ies_estimate: "有效范围未达阈值按 0 m 估算", measured: "录入实测值", mixed: "IES 与实测值", default: "模板默认 0 分", evidence: "录入审核结果", band: "规程档位"};

  // Store ZIP entries without compression. Workbook XML uses UTF-8 and all
  // internal file names are ASCII. Workbook sizes here fit standard ZIP32.
  const crcTable = Uint32Array.from({length: 256}, (_, n) => {
    for (let bit = 0; bit < 8; ++bit) n = (n & 1 ? 0xedb88320 : 0) ^ (n >>> 1);
    return n >>> 0;
  });
  function zip(files) {
    const records = [], directory = [];
    let offset = 0, directorySize = 0;
    for (const [name, xml] of files) {
      const bytes = encoder.encode(declaration + xml), path = encoder.encode(name);
      let crc = 0xffffffff;
      for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
      crc = (crc ^ 0xffffffff) >>> 0;
      const local = new Uint8Array(30 + path.length), entry = new Uint8Array(46 + path.length);
      const localView = new DataView(local.buffer), entryView = new DataView(entry.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(12, 0x21, true); // 1980-01-01
      localView.setUint32(14, crc, true);
      localView.setUint32(18, bytes.length, true);
      localView.setUint32(22, bytes.length, true);
      localView.setUint16(26, path.length, true);
      local.set(path, 30);
      entryView.setUint32(0, 0x02014b50, true);
      entryView.setUint16(4, 20, true);
      entry.set(local.subarray(4, 30), 6); // Same version, method, CRC and sizes.
      entryView.setUint32(42, offset, true);
      entry.set(path, 46);
      records.push(local, bytes);
      directory.push(entry);
      offset += local.length + bytes.length;
      directorySize += entry.length;
      if (offset + directorySize + 22 > 0xffffffff) throw new Error("导出文件超过 ZIP 大小限制");
    }
    const end = new Uint8Array(22), view = new DataView(end.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, files.length, true);
    view.setUint16(10, files.length, true);
    view.setUint32(12, directorySize, true);
    view.setUint32(16, offset, true);
    const output = new Uint8Array(offset + directorySize + end.length);
    let position = 0;
    for (const part of [...records, ...directory, end]) {
      output.set(part, position);
      position += part.length;
    }
    return output;
  }

  function escapeText(value) {
    if (value.length > 32767) throw new Error("单个值超过 Excel 单元格限制，请导出 JSON 明细");
    // XML 1.0 disallows C0 controls and unmatched UTF-16 surrogate halves.
    return value.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function* fields(value, prefix = "") {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; ++i) yield* fields(value[i], prefix + "[" + i + "]");
    } else if (value !== null && typeof value === "object") {
      for (const [key, v] of Object.entries(value)) yield* fields(v, prefix ? prefix + "." + key : key);
    } else yield [prefix, value];
  }
  // Column counts for these reports fit A–Z.
  function worksheet(rows, widths, {headers = [1], formats = {}, freeze = 1} = {}) {
    const columns = widths.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join("");
    const xml = ['<worksheet xmlns="' + spreadsheet + '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="' +
      freeze + '" topLeftCell="A' + (freeze + 1) + '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
      columns + '</cols><sheetData>'];
    let n = 0;
    for (const row of rows) {
      if (++n > 1048576) throw new Error("测量明细超过 Excel 行数限制，请导出 JSON 明细");
      const header = headers.includes(n);
      xml.push('<row r="' + n + '">');
      row.forEach((value, j) => {
        if (value == null) return;
        const address = String.fromCharCode(65 + j) + n;
        const style = header ? 1 : typeof value === "number" ? formats[j] || 0 : 0;
        const cell = '<c r="' + address + '" s="' + style + '"';
        if (typeof value === "number") {
          if (!Number.isFinite(value)) throw new Error(address + " 含无效数值");
          xml.push(cell + '><v>' + value + '</v></c>');
        } else if (typeof value === "boolean") xml.push(cell + ' t="b"><v>' + Number(value) + '</v></c>');
        else xml.push(cell + ' t="inlineStr"><is><t xml:space="preserve">' + escapeText(String(value)) + '</t></is></c>');
      });
      xml.push('</row>');
    }
    xml.push('</sheetData></worksheet>');
    return xml.join("");
  }

  const styles = '<styleSheet xmlns="' + spreadsheet + '">' +
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="0.000"/><numFmt numFmtId="165" formatCode="0.00#"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF214453"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  function scoreRows(report) {
    const summary = [
      ["整车得分", report.total, report.regulation_total],
      ["已评项小计", report.known_subtotal, report.regulation_known_subtotal],
      ...Object.entries(report.base_subtotals).map(([group, value]) => [groups[group] + "小计", value, report.regulation_base_subtotals[group]])
    ];
    const rows = [
      ["评价依据", report.basis, null, "灯光模式", report.has_adb ? "近光 + 远光 + ADB" : "近光 + 远光"],
      ["项目名称", report.project, null, "评算方式", report.assessment],
      ["组别", "评价项目", "测试值 (m)", "PPT 三位得分", "规程计分", "分值下限", "分值上限",
        "状态", "规程条款", "均值 (m)", "标准偏差 (m)", "满分界限 (m)", "取值来源", "说明"]
    ];
    for (const [label, score, regulation] of summary) {
      let state = score == null ? "待补数据" : "已评";
      if (score != null && regulation == null) state = "仅工程估算";
      if (label === "已评项小计" && report.missing.length) state = "尚有 " + report.missing.length + " 项未评";
      if (label === "已评项小计" && report.regulation_unassessed_count > report.unassessed_count)
        state = "含工程估算，规程仍有 " + report.regulation_unassessed_count + " 项未评";
      rows.push(["汇总", label, null, score, regulation, null, null, state]);
    }
    for (const item of report.items) {
      const source = item.value_source === "evidence" && item.score == null ? "人工待评" : sources[item.value_source] || item.value_source;
      const note = item.reason || item.missing_scenarios?.join("、") || (item.score == null ? "缺少有效测量值或审核数据" : "");
      rows.push([groups[item.group], item.label, item.value_m, item.score, item.regulation_score, item.min_score ?? 0,
        item.max_score, item.status === "estimated" ? "仅工程估算" : item.score == null ? "未评定" : "已评", item.clause, item.mean_m, item.sd_m, item.upper_m, source, note]);
    }
    return rows;
  }
  const lampCoordinates = "x_m 向右（−Y），y_m 向前（X），z_m 向上（Z），单位 m。括号中为网页安装坐标。yaw_deg 右偏为正，pitch_deg 上仰为正。";

  function* inputRows(r) {
    yield ["输入字段", "值"];
    yield ["评价依据", r.basis];
    yield ["原始灯位坐标", lampCoordinates];
    if (r.edition === "oem") {
      yield ["源工作簿 SHA256", r.source_sha256];
      yield* fields(r.input_config, "项目");
      yield* fields(r.inputs, "IES");
      return;
    }
    if (r.source_pdf_sha256) yield ["规程 PDF SHA256", r.source_pdf_sha256];
    if (r.edition === "iasi2026") {
      yield ["评分资料", r.source];
      yield ["评算方式", r.assessment];
      if (r.simulation_basis) yield ["道路仿真依据", r.simulation_basis];
      yield* fields(r.input_config, "项目");
      yield* fields(r.inputs, "IES");
      return;
    }
    yield ["路照接收面", r.projection];
    if (r.projection_1_5m) yield ["ADB 高层接收面", r.projection_1_5m];
    yield ["PPT 得分精度", r.score_precision.score];
    yield ["规程计分精度", r.score_precision.regulation_score];
    yield* fields(r.input_config, "项目");
    yield* fields(r.inputs, "IES");
  }
  function* detailRows(r) {
    yield ["测量字段", "值"];
    yield* fields(r.measurement_details);
    for (const item of r.items) {
      for (const key of ["scenario_values_m", "scenario_estimates_m", "evidence", "evidence_bands"]) if (item[key]) yield* fields(item[key], item.id + "." + key);
    }
  }
  function reportSheets(report) {
    if (report.edition === "oem") {
      const states = {pass:"达标", graded:"已定级", must_only:"达必达目标", fail:"未达标",
        measured_only:"仅记录", not_evaluated:"待测量", needs_condition:"待补条件"};
      const tiers = {must:"必达", recommend:"推荐", common:"各级共用", limit:"目标", requirement:"要求"};
      const gradeName = n => report.brand === 'baic' ? 'L' + n : n + '级';
      const rows = [["评价依据",report.basis],["项目名称",report.project],
        ["灯光","指标","测量值","单位","判定","达到等级","目标类别","比较符","限值","裕量","符合目标","来源单元格","取值来源","说明"]];
      for (const item of report.items) {
        for (const a of item.assessments.length ? item.assessments : [null]) {
          const grade = a?.tier.startsWith('grade_');
          rows.push([groups[item.group],item.label,item.value,item.unit,states[item.status],
            item.grade == null ? null : gradeName(item.grade),grade ? gradeName(a.tier.slice(6)) : tiers[a?.tier] ?? a?.tier,
            a?.op, a?.limit,a?.margin,a?.passed == null ? null : a.passed ? "是" : "否",
            a ? report.sheet + '!' + a.cell : item.clause,item.value_source,item.reason]);
        }
      }
      return [
        ["企标判定",worksheet(rows,[12,52,14,24,16,14,16,10,14,14,14,32,18,65],{headers:[3],freeze:3})],
        ["输入及依据",worksheet(inputRows(report),[70,92])]
      ];
    }
    if (report.edition === "iasi2026") {
      const names = {low_beam: "近光能见度", high_beam: "远光能见度", glare: "近光眩光", advanced: "高级前照灯"};
      const valueSources = {ies_estimate: "IES 道路仿真", samples: "录入照度记录", evidence: "车辆功能记录", measured: "录入实测值"};
      const rows = [
        ["评价依据", report.basis], ["项目名称", report.project, report.assessment],
        ["组别", "评价项目", "测试值", "单位", "得分", "分值下限", "分值上限", "依据", "说明", "取值来源"],
        ["汇总", report.includes_estimates ? "整车前照灯估算总分" : "整车前照灯总分", null, null, report.total, null, 17, "P33", report.aggregation_issue ||
          (report.total == null ? "待补试验数据" : "")],
        ["汇总", "已评项合计", null, null, report.known_subtotal]
      ];
      for (const [key, value] of Object.entries(report.base_subtotals))
        rows.push(["汇总", names[key], null, null, value]);
      for (const row of report.items)
        rows.push([names[row.group], row.label, row.value, row.unit, row.score, row.min_score ?? 0,
          row.max_score, row.clause, row.reason, valueSources[row.value_source]]);
      const sheets = [
        ["评分", worksheet(rows, [18, 40, 18, 12, 16, 14, 14, 26, 72, 21], {headers: [3], freeze: 3})],
        ["输入及依据", worksheet(inputRows(report), [70, 95])]
      ];
      if (Object.keys(report.measurement_details).length)
        sheets.push(["道路仿真明细", worksheet(detailRows(report), [70, 85])]);
      return sheets;
    }
    return [
      ["评分", worksheet(scoreRows(report), [18, 41, 17, 19, 21, 13, 13, 20, 27, 15, 17, 17, 23, 78],
        {headers: [3], freeze: 3, formats: {2: 2, 3: 2, 4: 3, 5: 3, 6: 3}})],
      ["测量明细", worksheet(detailRows(report), [85, 85])],
      ["输入及依据", worksheet(inputRows(report), [70, 95])]
    ];
  }
  function xlsx(report) {
    return workbookBytes(reportSheets(report));
  }
  function comparisonXlsx(outcomes) {
    const rows = CNCAPComparison.sheetRows(outcomes);
    const sheets = [["两版对照", worksheet(rows, [36, 17, 17, 17, 17, 17, 17, 17, 17, 17, 80],
      {formats: {1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2, 7: 3, 8: 3, 9: 3}})]];
    for (const year of ["2024", "2027"]) {
      if (outcomes[year]?.report) {
        for (const [name, xml] of reportSheets(outcomes[year].report)) sheets.push([year + name, xml]);
      }
    }
    return workbookBytes(sheets);
  }
  function workbookBytes(sheets) {
    const parts = [];
    const workbook = [], links = [], overrides = [];
    for (const [i, [name, sheet]] of sheets.entries()) {
      const target = "worksheets/sheet" + (i + 1) + ".xml";
      const id = "rId" + (i + 1);
      parts.push(["xl/" + target, sheet]);
      workbook.push('<sheet name="' + name + '" sheetId="' + (i + 1) + '" r:id="' + id + '"/>');
      links.push('<Relationship Id="' + id + '" Target="' + target + '" Type="' + docRel + '/worksheet"/>');
      overrides.push('<Override PartName="/xl/' + target + '" ContentType="' + contentType + 'worksheet+xml"/>');
    }
    const wrapRelationships = rels => '<Relationships xmlns="' + packageRel + '">' + rels + '</Relationships>';
    parts.push(["xl/workbook.xml", '<workbook xmlns="' + spreadsheet + '" xmlns:r="' + docRel + '"><sheets>' + workbook.join("") + '</sheets></workbook>'],
      ["xl/styles.xml", styles],
      ["_rels/.rels", wrapRelationships('<Relationship Id="rId1" Target="xl/workbook.xml" Type="' + docRel + '/officeDocument"/>')],
      ["xl/_rels/workbook.xml.rels", wrapRelationships(links.join("") + '<Relationship Id="rIdStyles" Target="styles.xml" Type="' + docRel + '/styles"/>')],
      ["[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' + contentType + 'sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="' + contentType + 'styles+xml"/>' + overrides.join("") + '</Types>']);
    return zip(parts);
  }
  return {xlsx, comparisonXlsx, lampCoordinates};
})();
