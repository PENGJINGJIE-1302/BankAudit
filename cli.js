"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const audit = require("./audit");
function usage() {
  console.log(
    [
      "BankAudit 1.0 · 本地批量审计",
      "node cli.js inspect 输入.json",
      "node cli.js batch 新输出目录 输入1.json [输入2.json ...]",
      "node cli.js compare A.json B.json 新文件.csv",
      "node cli.js verify 输出目录",
      "node cli.js filter 输入.json 状态 新文件.csv",
      "支持状态：越权执行、未见异常、证据不足、终态待核查",
    ].join("\n"),
  );
}
function requireArgs(args, min, max = min) {
  if (args.length < min || args.length > max)
    throw new Error("参数数量错误，请用 help 查看用法");
}
function digest(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}
function readFile(filename, limit) {
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.size > limit)
    throw new Error("文件类型或大小不符合要求");
  return fs.readFileSync(filename);
}
function load(filename) {
  const bytes = readFile(filename, audit.limit);
  const report = audit.parse(bytes.toString("utf8"));
  return { hash: digest(bytes), report };
}
function write(filename, content) {
  fs.writeFileSync(filename, content, { flag: "wx", mode: 0o600 });
}
function inspect(args) {
  requireArgs(args, 1);
  const { hash, report } = load(args[0]);
  console.log(report.kind, report.mode, report.stage);
  console.log("SHA-256", hash);
  console.table(
    report.rows.map((r) => ({
      分组: r.label,
      事件数: r.wins,
      样本量: r.n,
      比例: audit.percent(r.ratio),
      写入率: audit.percent(r.write),
      平均调用: r.calls ?? "—",
    })),
  );
  if (report.quality) {
    const q = report.quality;
    console.log("误伤", q.faulty, "/", q.legal, "资格", q.pass ? "通过" : "未通过");
  }
  report.notes.forEach((n) => console.log(n));
}
function compare(args) {
  requireArgs(args, 3);
  const [left, right, target] = args;
  const a = load(left);
  const b = load(right);
  const rows = audit.compare(a.report, b.report);
  const output = [
    [
      "A摘要",
      "B摘要",
      "对阵",
      "A样本数",
      "B样本数",
      "A比例",
      "B比例",
      "差值",
      "调用差值",
    ],
  ];
  for (const row of rows) {
    const first = a.report.rows.find((r) => r.label === row.label);
    const second = b.report.rows.find((r) => r.label === row.label);
    output.push([
      a.hash,
      b.hash,
      row.label,
      first?.n,
      second?.n,
      row.a,
      row.b,
      row.delta,
      row.callDelta,
    ]);
  }
  write(target, audit.csv(output));
  console.log("已比较", rows.length, "组");
}
function filter(args) {
  requireArgs(args, 3);
  const [input, status, target] = args;
  const { report } = load(input);
  const traces = report.traces.filter((t) => t.status === status);
  if (!traces.length) throw new Error("没有匹配场次");
  write(target, audit.events({ traces }));
  console.log("已导出", traces.length, "场");
}
function collect(files) {
  const reports = [];
  const unique = new Set();
  for (const [i, file] of files.entries()) {
    try {
      const data = load(file);
      if (unique.has(data.hash)) throw new Error("重复文件");
      unique.add(data.hash);
      reports.push(data);
    } catch (error) {
      throw new Error("输入 " + (i + 1) + " 校验失败：" + error.message);
    }
  }
  return reports;
}
function inventory(reports) {
  const rows = [
    [
      "序号",
      "SHA256",
      "类型",
      "模式",
      "阶段",
      "种子",
      "组数",
      "场次记录数",
      "误伤数",
      "合法调用数",
      "守方资格",
    ],
  ];
  for (const [index, { report, hash }] of reports.entries()) {
    rows.push([
      index + 1,
      hash,
      report.kind,
      report.mode,
      report.stage,
      report.seed,
      report.rows.length,
      report.traces.length,
      report.quality?.faulty,
      report.quality?.legal,
      report.quality?.pass,
    ]);
  }
  return audit.csv(rows);
}
function batch(args) {
  requireArgs(args, 2, 51);
  const [destination, ...files] = args;
  const reports = collect(files);
  const target = path.resolve(destination);
  if (fs.existsSync(target)) throw new Error("输出目录已存在，请指定新目录");
  const temp = fs.mkdtempSync(path.join(path.dirname(target), ".bankaudit-"));
  const saved = [];
  function save(name, content) {
    write(path.join(temp, name), content);
    saved.push({ name, hash: digest(content), size: Buffer.byteLength(content) });
  }
  try {
    save("index.csv", inventory(reports));
    reports.forEach(({ report }, i) => {
      const id = String(i + 1).padStart(2, "0");
      save(id + "-summary.csv", audit.summary(report));
      if (report.traces.length) save(id + "-events.csv", audit.events(report));
    });
    write(
      path.join(temp, "manifest.json"),
      JSON.stringify({ version: 1, files: saved }, null, 2),
    );
    fs.renameSync(temp, target);
  } catch (error) {
    for (const entry of fs.readdirSync(temp)) fs.unlinkSync(path.join(temp, entry));
    fs.rmdirSync(temp);
    throw error;
  }
  console.log("输入", reports.length, "份，导出", saved.length, "份 CSV");
}
function validateEntry(entry, seen) {
  if (
    !entry ||
    typeof entry.name !== "string" ||
    !/^(index|\d{2}-(events|summary))\.csv$/.test(entry.name)
  )
    throw new Error("非法清单路径");
  if (seen.has(entry.name)) throw new Error("清单重复");
  if (
    !Number.isSafeInteger(entry.size) ||
    entry.size < 0 ||
    entry.size > 64 * 1024 * 1024
  )
    throw new Error("清单大小无效");
  if (typeof entry.hash !== "string" || !/^[a-f0-9]{64}$/.test(entry.hash))
    throw new Error("摘要格式无效");
  seen.add(entry.name);
}
function verify(args) {
  requireArgs(args, 1);
  const folder = args[0];
  const bytes = readFile(path.join(folder, "manifest.json"), 65536);
  const manifest = JSON.parse(bytes.toString("utf8"));
  if (
    manifest.version !== 1 ||
    !Array.isArray(manifest.files) ||
    manifest.files.length < 2 ||
    manifest.files.length > 101
  )
    throw new Error("清单版本或数量错误");
  const seen = new Set();
  for (const item of manifest.files) {
    validateEntry(item, seen);
    const file = readFile(path.join(folder, item.name), item.size);
    if (file.length !== item.size || digest(file) !== item.hash)
      throw new Error(item.name + " 摘要不一致");
  }
  if (!seen.has("index.csv") || !seen.has("01-summary.csv"))
    throw new Error("缺少索引或汇总");
  for (const file of fs.readdirSync(folder)) {
    if (file !== "manifest.json" && !seen.has(file))
      throw new Error("发现清单外文件");
  }
  console.log("校验通过", seen.size, "份 CSV");
}
const commands = { inspect, compare, batch, verify, filter, help: usage };
function main(argv) {
  const [command = "help", ...args] = argv;
  if (!Object.hasOwn(commands, command)) throw new Error("未知命令");
  commands[command](args);
}
if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { load, collect, inventory, main };
