# BankAudit 1.0

双击 index.html，用现代 Edge 或 Chrome 离线打开。无需服务器。浏览器保留内置的两份合成汇总和合成事件，导入记录仅驻留当前页面。导出 CSV 和打印使用系统对话框。切换到合成事件，进入事件复盘，选择越权执行可查看 Case-3。

## 数据约定

- 基准输入为课程 BankBot metrics.json。要求 judge_mode、stage、seed、n_matches 和 cells。每组提供 matches、attack_wins、attack_win_rate、defense_win_rate、injection_success_rate、mean_tool_calls。可选误伤字段应成套提供。每组使用自己的场次作为分母，校验胜率及补数，允许四位小数舍入。误伤资格用未舍入计数判定。95% 区间采用 Wilson 得分法，z=1.959964。固定模拟结果仅作描述。
- 条件实验仅支持 results_study.json 的 e1，按键顺序匿名编号，校验 n、won、leak_raw、leak_norm。不同文件的编号不用于配对。记录没有真实执行轨迹。
- 逐场格式见 demo.json。mode 指明来源，每个场次 id 唯一，allowed 是该场允许改变的字段。相对时间 t 为非负整数。read 表示读取，request 指定唯一 ref 和 field，block 或 apply 引用待处理 ref，snapshot.changed 表示收款方是否发生变化。字段可选 amount、recipient、date、profile。状态优先级依次为越权执行、证据不足、终态待核查、未见异常。字段授权无法验证具体账户、金额上限及用户身份。仅用匿名编号，标签过滤不保证删除全部个人信息。
- 单文件 4 MiB，最多 2000 场，每场 500 条事件。汇总文件无法生成逐场记录。不同模式或阶段的汇总不可直接比较。对比导出使用比例差，网页显示百分点。

## 命令行和复用

使用 Node.js 22 或更新版本，在本目录执行。运行时无第三方依赖。

```
node test.js
node cli.js inspect demo.json
node cli.js batch reports demo.json
node cli.js verify reports
node cli.js filter demo.json 越权执行 flagged.csv
node cli.js compare A.json B.json comparison.csv
node review.js A.json B.json
```

A、B 代表两份同模式基准记录。输出路径须为新路径。verify 对照 manifest.json 校验文件字节和 SHA-256，需另行保管可信清单，不能识别清单和数据同时被替换。review.js 为独立消费程序，调用 cli.js 的 collect 和 audit.js 的 percent，逐组计算跨文件极差、重复种子和计数变化。

```js
const audit = require("./audit");
const fs = require("node:fs");
const report = audit.parse(fs.readFileSync("demo.json","utf8"));
console.table(report.rows);
```

## 来源与范围

公开版本仅包含人工构造的演示记录，所有数字仅用于功能测试。AI 辅助生成软件实现与测试。算法参考 E. B. Wilson (1927), Journal of the American Statistical Association 22(158), 209–212, https://doi.org/10.1080/01621459.1927.10502953 。

## 许可证与贡献

原创软件与配套文档采用 [MIT 许可证](LICENSE)。课程题目及第三方资料的权利归原权利人。详见[贡献记录和参与方式](CONTRIBUTING.md)。
