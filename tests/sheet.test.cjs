"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const { parse, decode } = require("../sheet.js");
const ref = "HB.import_ref";

test("经典脚本与 Node 入口均可解析", () => {
  const context = { TextDecoder, TextEncoder };
  vm.runInNewContext(readFileSync(require.resolve("../sheet.js"), "utf8"), context);
  const sheet = context.LedgerSheet;
  assert.equal(sheet.parse(sheet.decode(Buffer.from(ref))).headers[0], ref);
  assert.ok(Object.isFrozen(sheet));
});

test("UTF-8 严格解码，原始 BOM 只移除一次", () => {
  const text = '\uFEFF"' + ref + '"\r\n0001';
  const bytes = new TextEncoder().encode(text);
  assert.equal(decode(bytes.buffer), text);
  assert.equal(parse(decode(bytes)).rows[0].cells[0], "0001");
  assert.throws(() => parse(decode(Buffer.from("\uFEFF\uFEFF" + ref))), /控制字符/);
  for (const invalid of [[0xff], [0xc0, 0x80], [0xed, 0xa0, 0x80], [0xe4, 0xb8]]) {
    assert.throws(() => decode(Uint8Array.from(invalid)), /UTF-8/);
  }
  assert.throws(() => decode(null), /UTF-8/);
  assert.throws(() => parse(null), /UTF-8/);
  assert.throws(() => parse(ref + "\n\ud800"), /第 2 行第 1 列.*Unicode/);
});

test("单列无数据，空行与末尾换行不同，单列默认逗号", () => {
  for (const newline of ["", "\r", "\n", "\r\n"]) {
    assert.deepEqual(parse(ref + newline), {
      headers: [ref], columns: new Map([[ref, [0]]]), rows: [], delimiter: ","
    });
  }
  assert.deepEqual(parse(ref + "\n\n").rows, [{ line: 2, cells: [""] }]);
  assert.equal(parse(ref + "\na\tb").rows[0].cells[0], "a\tb");
  assert.equal(parse(ref + "\na,b", "\t").rows[0].cells[0], "a,b");
  assert.throws(() => parse(ref, ";"), /分隔符/);
});

test("混合换行、跨行引号、成对引号与原始空白不改变实际行号", () => {
  const csv = ref + ',备注,"地,名"\r\n001,"a""b\r\nc\rd\ne","  "\r' +
    "'=1+1,,\n,😀,\u200b\r\n";
  const expected = [
    { line: 2, cells: ["001", 'a"b\r\nc\rd\ne', "  "] },
    { line: 6, cells: ["'=1+1", "", ""] },
    { line: 7, cells: ["", "😀", "\u200b"] }
  ];
  assert.deepEqual(parse(csv).rows, expected);
  assert.deepEqual(parse(csv, ",").rows, expected);
  assert.equal(parse(csv).headers[2], "地,名");
});

test("TSV 可在表头含多个逗号，数据中带引号的制表符原样保留", () => {
  const tsv = "HB.field.a,b,c\t" + ref + '\r"xx\t,yy"\t03';
  assert.equal(parse(tsv).delimiter, "\t");
  assert.deepEqual(parse(tsv).rows, [{ line: 2, cells: ["xx\t,yy", "03"] }]);
  assert.deepEqual(parse(tsv), parse(tsv, "\t"));
  assert.throws(() => parse(tsv, ","), /控制字符/);
});

test("固定种子生成混合换行、引号和分隔符，逐格往返核对行号及内容", () => {
  let seed = 1234567;
  function next(max) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  }
  const tokens = ["\r", "\n", "\r\n", '"', "a", " ", "\t", ",", "\u200b", "\0", "😀"];
  const quote = s => '"' + s.replaceAll('"', '""') + '"';
  for (let k = 0; k < 100; k++) {
    const delimiter = k % 2 ? "," : "\t";
    const width = 2 + next(7);
    let input = ref + (delimiter + "HB.field.color").repeat(width - 1) + "\r\n";
    let line = 2;
    const expected = [];
    for (let j = 0; j < 10; j++) {
      const cells = Array.from({ length: width }, () =>
        Array.from({ length: next(20) }, () => tokens[next(tokens.length)]).join(""));
      const row = cells.map(quote).join(delimiter) + tokens[next(3)];
      expected.push({ line, cells });
      input += row;
      line += row.match(/\r\n|\r|\n/g).length;
    }
    assert.deepEqual(parse(input).rows, expected);
  }
});

test("保留原始表头、大小写、未知列、同名自定义列全部坐标", () => {
  const names = ["HB.field.Color", "HB.field.color", ref, "__proto__", "constructor",
    "HB.field.Color", "HB.labels", "HB.purchase_time", "HB.sold_time", "HB.IMPORT_REF"];
  const result = parse(names.join(","));
  assert.deepEqual(result.headers, names);
  assert.deepEqual([...result.columns], [
    ["HB.field.Color", [0, 5]], ["HB.field.color", [1]], [ref, [2]],
    ["__proto__", [3]], ["constructor", [4]], ["HB.tags", [6]],
    ["HB.purchase_date", [7]], ["HB.sold_date", [8]], ["HB.IMPORT_REF", [9]]
  ]);
});

test("表头缺失、空白、控制字符、重复及别名冲突定位到列", () => {
  for (const value of ["", "\uFEFF", "hb.import_ref", "HB.name"]) {
    assert.throws(() => parse(value), /第 1 行.*缺少/);
  }
  for (const name of ["", " ", " A", "A\u3000", '"A\nB"', "a\u200bb", "a\0b", "HB.field."]) {
    assert.throws(() => parse(ref + "," + name), /第 1 行第 2 列/);
  }
  for (const name of [ref, "HB.name", "HB.labels", "other", "hb.field.x"]) {
    assert.throws(() => parse([name, name, ref].join(",")), /第 2 列.*第 1 列.*重复/);
  }
  for (const [a, b] of [["labels", "tags"], ["purchase_time", "purchase_date"], ["sold_time", "sold_date"]]) {
    for (const pair of [[a, b], [b, a]]) {
      assert.throws(() => parse(ref + ",HB." + pair.join(",HB.")), /第 3 列.*第 2 列.*别名冲突/);
    }
  }
});

test("不规则引号、缺列、多列与空行均定位到实际行", () => {
  const start = ref + ',备注\n1,"a\r\nb"\n';
  assert.throws(() => parse(start + '2,b"c'), /第 4 行第 2 列.*未加引号/);
  assert.throws(() => parse(start + '2,"b\rc" '), /第 5 行第 2 列.*多余/);
  assert.throws(() => parse(start + '2,"b\rc""'), /第 4 行第 2 列.*未闭合/);
  for (const row of ["2", "2,,", "\n", '"2\n3"']) {
    assert.throws(() => parse(start + row), /第 4 行.*列数不符/);
  }
});

test("长度按解引号后的 UTF-16 单位限制", () => {
  const name = "😀".repeat(80);
  assert.equal(parse(ref + "," + name).headers[1], name);
  assert.throws(() => parse(ref + "," + name + "X"), /第 2 列.*160/);
  const quotes = '"'.repeat(65536);
  assert.equal(parse(ref + '\n"' + quotes.repeat(2) + '"').rows[0].cells[0], quotes);
  assert.throws(() => parse(ref + '\n"' + quotes.repeat(2) + 'x"'), /第 2 行.*65536/);
  assert.throws(() => parse(ref + "\n" + "a".repeat(65537)), /65536/);
});

test("每表列数、数据行数和数据格数的闭区间上限", () => {
  const header = width => ref + ",HB.field.颜色".repeat(width - 1);
  assert.equal(parse(header(256)).headers.length, 256);
  assert.throws(() => parse(header(257)), /第 257 列.*256/);
  const tall = ref + "\n1".repeat(10000);
  assert.equal(parse(tall).rows.length, 10000);
  assert.throws(() => parse(tall + "\n1"), /第 10002 行.*10000/);
  const row = "\n" + ",".repeat(99);
  const large = header(100) + row.repeat(4000);
  assert.equal(parse(large).rows.length, 4000);
  assert.throws(() => parse(large + row), /第 4002 行.*400000/);
});

test("8 MiB 以 UTF-8 字节数为准，包含 BOM 和换行", () => {
  const maxBytes = 8 * 1024 * 1024;
  const start = "\uFEFF" + ref + ("\n" + "中".repeat(21845)).repeat(127);
  const input = start + "\n" + "a".repeat(maxBytes - Buffer.byteLength(start) - 1);
  assert.equal(Buffer.byteLength(input), maxBytes);
  assert.equal(parse(decode(Buffer.from(input))).rows.length, 128);
  assert.throws(() => parse(input + "a"), /8 MiB/);
  assert.throws(() => decode(new Uint8Array(maxBytes + 1)), /8 MiB/);
});
