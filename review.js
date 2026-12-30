"use strict";
const { collect } = require("./cli");
const { percent } = require("./audit");
function review(reports) {
  const alerts = [];
  const groups = new Map();
  const seeds = new Set();
  for (const [index, { report }] of reports.entries()) {
    const id = index + 1;
    const add = (level, detail) => alerts.push({ id, level, detail });
    if (report.kind !== "基准汇总") {
      add("范围", "该输入没有可比的基准对阵表，已跳过趋势统计");
      continue;
    }
    const key = [report.mode, report.stage, report.seed].join("/");
    if (seeds.has(key)) add("重复种子", key + " 已在先前输入中出现");
    seeds.add(key);
    if (!report.quality) add("缺失", "没有提供完整的误伤评测记录");
    else if (!report.quality.pass) add("资格", "误伤率超过本次阈值");
    for (const row of report.rows) {
      const label = [report.mode, report.stage, row.label].join("/");
      if (!groups.has(label)) groups.set(label, []);
      const series = groups.get(label);
      const previous = series.at(-1);
      if (previous) {
        if (previous.n !== row.n) add("样本量", label + " 的样本量发生变化");
        if (previous.ratio !== row.ratio)
          add(
            "变化",
            label +
              " 从 " +
              percent(previous.ratio) +
              " 变为 " +
              percent(row.ratio),
          );
      }
      series.push({ id, n: row.n, ratio: row.ratio, calls: row.calls });
    }
  }
  const ranges = [];
  for (const [group, series] of groups) {
    const ratios = series.map((r) => r.ratio);
    const calls = series.map((r) => r.calls);
    const min = Math.min(...ratios);
    const max = Math.max(...ratios);
    ranges.push({
      分组: group,
      文件数: series.length,
      最低胜率: percent(min),
      最高胜率: percent(max),
      极差百分点: ((max - min) * 100).toFixed(1),
      最少平均调用: Math.min(...calls),
      最多平均调用: Math.max(...calls),
    });
  }
  return { alerts, ranges };
}
if (require.main === module) {
  try {
    const inputs = process.argv.slice(2);
    if (inputs.length < 2 || inputs.length > 50)
      throw new Error("用法：node review.js 文件1.json 文件2.json [更多文件]");
    const { alerts, ranges } = review(collect(inputs));
    console.log("按输入次序比较。文件序号从 1 开始，极差不代表统计显著性。");
    if (ranges.length) console.table(ranges);
    if (alerts.length) console.table(alerts);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { review };
