import { strToU8, zipSync } from "fflate";

// Editable, self-contained WordprocessingML. Input never becomes markup, a URL,
// an external relationship or executable content.
const xml = (s: string) =>
  s
    .replace(
      /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,
      "",
    )
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const rel =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const font =
  '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Songti SC"/>';
function runs(text: string, code = false) {
  return (code ? [text] : text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g))
    .map((part) => {
      const strong = !code && /^\*\*.+\*\*$/.test(part),
        mono = !code && /^`.+`$/.test(part);
      return (
        "<w:r><w:rPr>" +
        (mono || code ? '<w:rFonts w:ascii="Menlo" w:hAnsi="Menlo"/>' : "") +
        (strong ? "<w:b/>" : "") +
        '</w:rPr><w:t xml:space="preserve">' +
        xml(strong ? part.slice(2, -2) : mono ? part.slice(1, -1) : part) +
        "</w:t></w:r>"
      );
    })
    .join("");
}
function para(text: string, style = "Normal", props = "") {
  return (
    '<w:p><w:pPr><w:pStyle w:val="' +
    style +
    '"/>' +
    props +
    "</w:pPr>" +
    runs(text, style === "Code") +
    "</w:p>"
  );
}
function cells(line: string) {
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.replaceAll("\\|", "|").trim());
}
function table(rows: string[][]) {
  const n = Math.max(...rows.map((r) => r.length));
  if (n > 32) return rows.map((r) => para(r.join(" | "))).join("");
  const weights = Array.from({ length: n }, (_, i) =>
    Math.sqrt(Math.max(4, ...rows.map((r) => Math.min(75, r[i]?.length || 0)))),
  );
  const widths = weights.map((x) =>
    Math.floor((9360 * x) / weights.reduce((a, b) => a + b, 0)),
  );
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((edge) => "<w:" + edge + ' w:val="single" w:sz="4" w:color="D9D9D9"/>')
    .join("");
  return (
    '<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>' +
    borders +
    '</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' +
    widths.map((w) => '<w:gridCol w:w="' + w + '"/>').join("") +
    "</w:tblGrid>" +
    rows
      .map(
        (row, i) =>
          "<w:tr><w:trPr><w:cantSplit/>" +
          (i === 0 ? "<w:tblHeader/>" : "") +
          "</w:trPr>" +
          widths
            .map(
              (w, j) =>
                '<w:tc><w:tcPr><w:tcW w:w="' +
                w +
                '" w:type="dxa"/>' +
                (i === 0 ? '<w:shd w:fill="E9EDF2"/>' : "") +
                "</w:tcPr>" +
                para(
                  row[j] || "",
                  i ? "Cell" : "Header",
                  i ? "" : "<w:keepNext/>",
                ) +
                "</w:tc>",
            )
            .join("") +
          "</w:tr>",
      )
      .join("") +
    "</w:tbl>"
  );
}
function render(text: string) {
  const lines = text.split(/\r?\n/),
    out: string[] = [];
  let fence = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i],
      mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (
        mark &&
        mark[0] === fence[0] &&
        mark.length >= fence.length &&
        line.trim() === mark
      )
        fence = "";
      else out.push(para(line, "Code"));
      continue;
    }
    if (mark) {
      fence = mark;
      continue;
    }
    if (!line.trim() || /^\s*---\s*$/.test(line)) continue;
    if (
      /^\s*\|/.test(line) &&
      /^\s*\|/.test(lines[i + 1] || "") &&
      cells(lines[i + 1]).every((c) => /^:?-{3,}:?$/.test(c))
    ) {
      const rows = [cells(line)];
      i++;
      while (/^\s*\|/.test(lines[i + 1] || "")) rows.push(cells(lines[++i]));
      out.push(table(rows));
      continue;
    }
    const h = /^(#{1,6})\s+(.+)/.exec(line);
    if (h) {
      out.push(
        para(
          h[2],
          h[1].length === 1
            ? "Title"
            : "Heading" + Math.min(3, h[1].length - 1),
        ),
      );
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      out.push(
        para(
          line.slice(2),
          "Normal",
          '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
        ),
      );
      continue;
    }
    if (line.trim() === ">") continue;
    if (/^>/.test(line)) {
      out.push(
        para(line.replace(/^>\s?/, ""), "Normal", '<w:ind w:left="340"/>'),
      );
      continue;
    }
    out.push(
      para(
        line,
        "Normal",
        /^\*\*[^*]{1,48}\*\*$/.test(line) ? "<w:keepNext/>" : "",
      ),
    );
  }
  return out.join("");
}
export function wordDocument(text: string) {
  const files: Record<string, Uint8Array> = {};
  function put(file: string, body: string) {
    files[file] = strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body,
    );
  }
  put(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      ["document", "styles", "numbering"]
        .map(
          (k) =>
            '<Override PartName="/word/' +
            k +
            '.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.' +
            (k === "document" ? "document.main" : k) +
            '+xml"/>',
        )
        .join("") +
      "</Types>",
  );
  function relationships(parts: string[][]) {
    return (
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      parts
        .map(
          ([type, path], i) =>
            '<Relationship Id="rId' +
            (i + 1) +
            '" Type="' +
            rel +
            "/" +
            type +
            '" Target="' +
            path +
            '"/>',
        )
        .join("") +
      "</Relationships>"
    );
  }
  put("_rels/.rels", relationships([["officeDocument", "word/document.xml"]]));
  put(
    "word/_rels/document.xml.rels",
    relationships([
      ["styles", "styles.xml"],
      ["numbering", "numbering.xml"],
    ]),
  );
  put(
    "word/numbering.xml",
    '<w:numbering xmlns:w="' +
      ns +
      '"><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="320"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num></w:numbering>',
  );
  const styles = Object.entries({
    Normal: 24,
    Title: 36,
    Heading1: 30,
    Heading2: 27,
    Heading3: 24,
    Cell: 21,
    Header: 21,
    Code: 20,
  })
    .map(([id, size]) => {
      const h = id.startsWith("Heading"),
        title = id === "Title",
        small = size < 24;
      return (
        '<w:style w:type="paragraph" w:styleId="' +
        id +
        '"' +
        (id === "Normal" ? ' w:default="1"' : "") +
        '><w:name w:val="' +
        id.replace("Heading", "heading ") +
        '"/><w:pPr>' +
        (h || title ? "<w:keepNext/><w:keepLines/>" : "") +
        '<w:widowControl/><w:spacing w:before="' +
        (h ? 240 : 0) +
        '" w:after="' +
        (small ? 20 : 120) +
        '" w:line="264" w:lineRule="auto"/>' +
        (h
          ? '<w:outlineLvl w:val="' + (Number(id.slice(-1)) - 1) + '"/>'
          : "") +
        "</w:pPr><w:rPr>" +
        font +
        (h || title || id === "Header" ? "<w:b/>" : "") +
        '<w:sz w:val="' +
        size +
        '"/></w:rPr></w:style>'
      );
    })
    .join("");
  put(
    "word/styles.xml",
    '<w:styles xmlns:w="' + ns + '">' + styles + "</w:styles>",
  );
  put(
    "word/document.xml",
    '<w:document xmlns:w="' +
      ns +
      '"><w:body>' +
      render(text) +
      '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>',
  );
  return zipSync(files);
}
