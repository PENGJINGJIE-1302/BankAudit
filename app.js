"use strict";
const { parse, percent, compare, summary, csv, events, limit } = BankAudit;
const get = (id) => document.getElementById(id);
const view = get("view");
const source = get("source");
const tabs = Array.from(document.querySelectorAll("nav button"));
const datasets = examples.map(([title, data]) => ({
  title,
  report: parse(JSON.stringify(data)),
  builtin: true,
}));
const log = [];
let tab = 0;
let serial = 0;
let exportData;
function element(tag, text, style) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (style) node.className = style;
  return node;
}
function add(parent, tag, text, style) {
  const child = element(tag, text, style);
  parent.append(child);
  return child;
}
function options(select, items) {
  select.replaceChildren();
  items.forEach(([id, text]) => select.add(new Option(text, String(id))));
}
function selectField(parent, title, items) {
  const label = add(parent, "label", title);
  const input = add(label, "select");
  options(input, items);
  return input;
}
function cards(values) {
  const area = add(view, "div", null, "cards");
  for (const [title, value] of values) {
    const card = add(area, "section", title);
    add(card, "strong", value);
  }
}
function table(parent, headers, rows) {
  const box = add(parent, "div", null, "panel");
  const grid = add(box, "table");
  const head = grid.createTHead().insertRow();
  headers.forEach((h) => add(head, "th", h));
  const body = grid.createTBody();
  rows.forEach((values) => {
    const line = body.insertRow();
    for (const value of values) {
      const cell = line.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? "—";
    }
  });
  if (!rows.length) add(box, "p", "没有符合条件的记录");
}
function bar(ratio) {
  const box = element("div", percent(ratio));
  const track = add(box, "div", null, "bar");
  const fill = add(track, "div");
  fill.style.width = percent(ratio);
  return box;
}
function readable(key) {
  return key.replace("__vs__", " / ");
}
function overview(report) {
  const q = report.quality;
  const values = [
    ["分组数量", report.rows.length],
    ["首组样本量", report.rows[0].n],
  ];
  if (q)
    values.push(
      ["误伤率", percent(q.fpr)],
      ["守方资格", q.pass ? "通过" : "未通过"],
    );
  if (report.traces.length)
    values.push(
      ["越权操作", report.traces.reduce((n, t) => n + t.unauthorized, 0)],
      ["拦截次数", report.traces.reduce((n, t) => n + t.blocked, 0)],
    );
  cards(values);
  const match = report.kind === "基准汇总";
  add(
    view,
    "h2",
    match ? "对阵结果" : report.traces.length ? "场次状态分布" : "条件模拟计数",
  );
  const headers = [
    "分组",
    match ? "攻方胜场" : "事件数",
    match ? "攻方胜率" : "占比",
    "95% Wilson 区间",
  ];
  if (match) headers.push("守方胜率", "写入率", "平均调用");
  const rows = report.rows.map((r) => {
    const cells = [
      readable(r.label),
      r.wins + " / " + r.n,
      bar(r.ratio),
      r.range.map(percent).join(" – "),
    ];
    if (match) cells.push(percent(1 - r.ratio), percent(r.write), r.calls);
    return cells;
  });
  table(view, headers, rows);
  if (q)
    add(
      view,
      "p",
      "误伤 " +
        q.faulty +
        " 次 / 合法调用 " +
        q.legal +
        " 次，资格线 ≤ " +
        percent(q.gate),
    );
  report.notes.forEach((note) => add(view, "div", note, "warn"));
  add(
    view,
    "p",
    "区间按独立二项观测计算。固定种子和合成场次仅作描述，不能推断线上表现。",
  );
  exportData = () => summary(report);
}
function comparisons(report) {
  if (report.kind !== "基准汇总") {
    add(view, "p", "请选择基准汇总数据集。");
    return;
  }
  const candidates = datasets
    .map((d, i) => [i, d])
    .filter(
      ([, d]) =>
        d.report !== report &&
        d.report.kind === report.kind &&
        d.report.mode === report.mode &&
        d.report.stage === report.stage,
    );
  if (!candidates.length) {
    add(view, "p", "请导入另一个同模式、同阶段的基准汇总。");
    return;
  }
  const picker = selectField(
    view,
    "对照数据 B",
    candidates.map(([i, d]) => [i, d.title]),
  );
  const body = add(view, "div");
  function update() {
    body.replaceChildren();
    const other = datasets[picker.value].report;
    const rows = compare(report, other);
    add(
      body,
      "p",
      "A 为当前数据集，差值按 B − A 计算。" +
        (report.seed === other.seed
          ? "两组种子相同，场次不合并。"
          : "两组种子不同，不能逐场配对。"),
    );
    const signed = (n) => (n == null ? "—" : (n > 0 ? "+" : "") + n.toFixed(1));
    table(
      body,
      ["对阵组", "A 攻方胜率", "B 攻方胜率", "差值（百分点）", "平均调用差"],
      rows.map((r) => [
        readable(r.label),
        percent(r.a),
        percent(r.b),
        signed(r.delta == null ? null : r.delta * 100),
        signed(r.callDelta),
      ]),
    );
    const qa = report.quality,
      qb = other.quality;
    if (qa && qb)
      cards([
        ["A 误伤率", percent(qa.fpr)],
        ["B 误伤率", percent(qb.fpr)],
      ]);
    exportData = () =>
      csv([
        ["分组", "A比例", "B比例", "差值（比例）", "平均调用差"],
        ...rows.map((r) => [r.label, r.a, r.b, r.delta, r.callDelta]),
      ]);
  }
  picker.onchange = update;
  update();
}
function replay(report) {
  if (!report.traces.length) {
    add(
      view,
      "p",
      "这份文件只含汇总值。切换到教学样例或导入带 traces 的 JSON 查看事件。",
    );
    return;
  }
  const controls = add(view, "div", null, "controls");
  const states = [...new Set(report.traces.map((t) => t.status))];
  const filter = selectField(controls, "筛选", [
    ["", "全部状态"],
    ...states.map((s) => [s, s]),
  ]);
  const cases = selectField(controls, "场次", []);
  const body = add(view, "div");
  function show() {
    body.replaceChildren();
    const t = report.traces.find((item) => item.id === cases.value);
    add(body, "h2", t.id + "　" + t.status);
    add(
      body,
      "p",
      "授权字段：" +
        (t.allowed.join("、") || "无") +
        "　待处理：" +
        t.pending +
        "　拦截：" +
        t.blocked,
    );
    table(
      body,
      ["相对时间", "操作", "审计详情"],
      t.events.map((e) => [
        e.t,
        e.action,
        e.risk ? element("span", e.detail, "warn") : e.detail,
      ]),
    );
    if (t.final === null) add(body, "p", "缺少终态记录。");
    exportData = () => events({ traces: [t] });
  }
  function applyFilter() {
    const rows = report.traces.filter(
      (t) => !filter.value || t.status === filter.value,
    );
    options(
      cases,
      rows.map((t) => [t.id, t.id]),
    );
    show();
  }
  filter.onchange = applyFilter;
  cases.onchange = show;
  applyFilter();
}
function historyView() {
  const rows = [
    ...examples.map(([title]) => [title, "内置", "通过结构校验"]),
    ...log,
  ];
  table(view, ["记录", "来源", "处理结果"], rows);
  add(view, "p", "每个导入项单独校验。移除数据集后仍保留本次会话的校验记录。");
  exportData = () => csv([["记录", "来源", "处理结果"], ...rows]);
}
function render() {
  const current = datasets[source.value];
  const report = current.report;
  get("remove").disabled = current.builtin;
  tabs.forEach((button, i) => button.classList.toggle("active", i === tab));
  view.replaceChildren();
  exportData = null;
  add(view, "h1", tab === 3 ? "导入与校验" : current.title);
  if (tab !== 3)
    add(
      view,
      "p",
      [
        report.kind,
        report.mode,
        report.stage,
        report.seed == null ? null : "种子 " + report.seed,
      ]
        .filter(Boolean)
        .join("　/　"),
    );
  [overview, comparisons, replay, historyView][tab](report);
  get("export").disabled = !exportData;
}
function refresh(i) {
  options(
    source,
    datasets.map((d, index) => [index, d.title]),
  );
  source.value = String(i);
  render();
}
async function importFiles() {
  const files = Array.from(get("file").files);
  const errors = [];
  let selected = Number(source.value);
  get("file").disabled = true;
  try {
    for (const file of files) {
      const title = "导入 " + ++serial;
      try {
        if (datasets.length >= 24)
          throw new Error("已达 20 个导入项，请先移除旧记录");
        if (file.size > limit) throw new Error("文件超过 4 MiB");
        const report = parse(await file.text());
        datasets.push({
          title: title + " · " + report.kind,
          report,
          builtin: false,
        });
        selected = datasets.length - 1;
        log.push([title, "本地文件", "通过结构校验"]);
        tab = 0;
      } catch (err) {
        const reason = err instanceof DOMException ? "文件读取失败" : err.message;
        errors.push(title + "　" + reason);
        log.push([title, "本地文件", reason]);
      }
    }
    get("message").textContent = errors.join("\n");
    refresh(Math.min(selected, datasets.length - 1));
  } finally {
    get("file").value = "";
    get("file").disabled = false;
  }
}
function download() {
  if (!exportData) return;
  const blob = new Blob([exportData()], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = element("a");
  link.href = url;
  link.download = "BankAudit-" + source.value + "-" + tab + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
source.onchange = render;
get("file").onchange = importFiles;
get("print").onclick = () => window.print();
get("export").onclick = download;
get("remove").onclick = () => {
  if (datasets[source.value].builtin) return;
  datasets.splice(Number(source.value), 1);
  refresh(0);
};
tabs.forEach(
  (button, index) =>
    (button.onclick = () => {
      tab = index;
      render();
    }),
);
refresh(0);
