(function () {
  "use strict";

  const MAX_BYTES = 8 * 1024 * 1024;
  const MAX_ROWS = 10000;
  const MAX_COLUMNS = 256;
  const MAX_CELLS = 400000;
  const MAX_HEADER = 160;
  const MAX_VALUE = 65536;
  const aliases = new Map([
    ["HB.labels", "HB.tags"],
    ["HB.purchase_time", "HB.purchase_date"],
    ["HB.sold_time", "HB.sold_date"]
  ]);

  function limitBytes(size) {
    if (size > MAX_BYTES) throw new Error("文件超过 8 MiB，请分表后重试");
  }

  function decode(bytes) {
    if (!(bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes))) {
      throw new Error("需要 UTF-8 文件字节");
    }
    limitBytes(bytes.byteLength);
    // Leave the BOM for parse() so a doubled BOM cannot disappear silently.
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new Error("文件不是有效的 UTF-8，请另存为 UTF-8 后重试");
    }
  }

  function fail(line, column, message) {
    const where = column ? `第 ${line} 行第 ${column} 列` : `第 ${line} 行`;
    throw new Error(`${where}：${message}`);
  }

  function indexHeaders(headers) {
    const columns = new Map();
    headers.forEach((name, index) => {
      if (!name) fail(1, index + 1, "表头为空");
      if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u.test(name)) {
        fail(1, index + 1, "表头含控制字符、格式字符或换行");
      }
      if (name.trim() !== name) fail(1, index + 1, "表头含首尾空白");
      if (name === "HB.field.") fail(1, index + 1, "自定义列缺少字段名");
      const key = aliases.get(name) ?? name;
      const previous = columns.get(key);
      if (!previous) columns.set(key, [index]);
      else if (name.startsWith("HB.field.")) previous.push(index);
      else {
        const reason = headers[previous[0]] === name ? "表头重复" : "表头别名冲突";
        fail(1, index + 1, `与第 ${previous[0] + 1} 列${reason}`);
      }
    });
    if (!columns.has("HB.import_ref")) fail(1, 0, "缺少 HB.import_ref 表头，请检查大小写和分隔符");
    return columns;
  }

  function parse(text, delimiter = "auto") {
    if (typeof text !== "string") throw new Error("需要 UTF-8 表格文本");
    limitBytes(text.length);
    // At most three UTF-8 bytes per UTF-16 code unit.
    if (text.length * 3 > MAX_BYTES) limitBytes(new TextEncoder().encode(text).length);
    if (delimiter === "auto") {
      // A valid header cannot contain a tab, even in quotes. TSV names can contain commas.
      delimiter = /^[^\r\n\t]*\t/.test(text) ? "\t" : ",";
    }
    if (delimiter !== "," && delimiter !== "\t") throw new Error("分隔符仅支持自动、逗号或制表符");
    let i = text.startsWith("\uFEFF") ? 1 : 0;
    let line = 1;
    let headers, columns;
    const rows = [];

    function newline() {
      return text[i] === "\r" || text[i] === "\n";
    }

    function advanceLine() {
      i += text[i] === "\r" && text[i + 1] === "\n" ? 2 : 1;
      line++;
    }

    function readField(column) {
      const firstLine = line;
      const limit = headers ? MAX_VALUE : MAX_HEADER;
      const quoted = text[i] === '"';
      if (quoted) i++;
      const start = i;
      let escaped = 0;
      while (true) {
        if (i - start - escaped > limit) {
          fail(firstLine, column, `${headers ? "单元格" : "表头"}超过 ${limit} 个 UTF-16 单位`);
        }
        if (i === text.length) {
          if (quoted) fail(firstLine, column, "引号未闭合");
          break;
        }
        if (!quoted && (text[i] === delimiter || newline())) break;
        if (text[i] === '"') {
          if (!quoted) fail(line, column, "未加引号的字段中出现引号");
          if (text[i + 1] !== '"') break;
          escaped++;
          i += 2;
        } else if (newline()) advanceLine();
        else i++;
      }
      const raw = text.slice(start, i);
      if (quoted) {
        i++;
        if (i < text.length && text[i] !== delimiter && !newline()) {
          fail(line, column, "闭合引号后有多余字符");
        }
      }
      if (/\p{Cs}/u.test(raw)) fail(firstLine, column, "含无效 Unicode 字符");
      return escaped ? raw.replace(/""/g, '"') : raw;
    }

    while (i < text.length) {
      if (rows.length >= MAX_ROWS) fail(line, 0, `数据超过 ${MAX_ROWS} 行`);
      if (headers && (rows.length + 1) * headers.length > MAX_CELLS) {
        fail(line, 0, `数据超过 ${MAX_CELLS} 个单元格`);
      }
      const firstLine = line;
      const cells = [readField(1)];
      while (text[i] === delimiter) {
        if (cells.length >= MAX_COLUMNS) fail(line, cells.length + 1, `超过 ${MAX_COLUMNS} 列`);
        i++;
        cells.push(readField(cells.length + 1));
      }
      if (newline()) advanceLine();
      if (!headers) {
        headers = cells;
        columns = indexHeaders(headers);
      } else {
        if (cells.length !== headers.length) {
          fail(firstLine, 0, `列数不符，表头有 ${headers.length} 列，此行有 ${cells.length} 列`);
        }
        rows.push({ line: firstLine, cells });
      }
    }
    if (!headers) fail(1, 0, "缺少表头");
    return { headers, columns, rows, delimiter };
  }

  const api = Object.freeze({ parse, decode });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.LedgerSheet = api;
})();
