---
name: teach-capture
description: 把错题图片（或口头描述的题）整理成结构化错题并录入教辅系统。用户说"录这道错题""把这几张错题录进去""录入这道题"时使用。
---

# 错题录入

把学生的错题整理成「题目 + 我的错误 + 正确思路 + 分步思维链」，通过 API Key 写入家里的教辅系统。
识别由你完成，后端只做校验与存储 —— 它不调用任何模型。

## 流程

严格按顺序，**不要跳步**。

### 0. 自检（每次会话第一次录入前）

```bash
node .workbuddy/skills/teach-capture/scripts/ping.mjs
```

输出「已连接：某某」才继续。失败就停下，把错误原文告诉用户 —— 多数是凭据文件没放对位置
（`~/.workbuddy/teach/` 下没有 `.env`）。
**不要**在自检失败时继续识别：白费一次模型调用，用户还会以为系统坏了。

### 1. 拿到图片

优先从项目根的 `inbox/` 目录读取（学生把图片拖进去）。若有多个文件，按修改时间从旧到新逐个处理。

会话里直接贴的图也可以，但**必须确认能读到字节**（拿到本地路径并能读取）。读不到就让用户存到 `inbox/`。

### 2. 上传（无图则跳过）

```bash
node .workbuddy/skills/teach-capture/scripts/upload.mjs inbox/xxx.jpg --note "第3题我忘了一正一负"
```

- `--note` 是学生那句话的原话，**错因的唯一来源**，不要改写、不要省略；
- 输出里的 `deduped: true` 表示这张图之前传过：**跳过识别**，直接用它的 `imageId` 继续；
- 成功后把图片移到 `inbox/done/`，避免下次重复处理。

### 3. 识别与结构化

先读页眉的**印刷标题**（如「用配方法解较简单的一元二次方程」）来定知识点 —— 比从题干语义反推准得多，也便宜得多。

逐题切分，每题产出：

| 字段 | 要求 |
| --- | --- |
| `seq` | 图内题号，从 1 开始；同一页两次识别必须给同样的题号 |
| `type` | `fill` / `choice` / `solve` / `judge` |
| `stem` | 题干纯文本 |
| `stemLatex` | 公式的 LaTeX（可选） |
| `options` | 选择题选项 `[{ key, text }]` |
| `answer` | 正确答案 |
| `studentAnswer` | 学生作答原文 |
| `answerStruck` | 作答被红笔划掉时为 `true` —— **不能把作废答案当成有效作答** |
| `complete` | 题干是否完整（**逐题判断**，整页看着完整不代表单题没被裁） |
| `verdict` | 有红 ✗ → `wrong`；有红 ✓ → `right`；看不出来 → `unknown` |
| `errorAnalysis` | **错在哪一步、为什么错**，2–4 句，必须引用学生的实际作答作为证据 |
| `solution` | 正确解法（Markdown + LaTeX），含最终答案 |
| `thinkingChain` | `[{ title, detail }]`，每步讲一个决策点，`detail` 里写"为什么这么做" |
| `confidence` | 0–1 |

**三个解析字段不要互相重复**：`errorAnalysis` 只答"我错在哪"，`solution` 答"正确路径与答案"，`thinkingChain` 答"每步为什么"。

### 4. 本地校验

```bash
node .workbuddy/skills/teach-capture/scripts/validate.mjs outbox/xxx.json
```

有错就按提示改，改完再校验。**不要**带着错误去提交 —— 一次往返几十秒。

### 5. 提交

```bash
# 有图
node .workbuddy/skills/teach-capture/scripts/submit.mjs --image 12 outbox/xxx.json
# 无图（老师口述、家长补录）
node .workbuddy/skills/teach-capture/scripts/submit.mjs --text outbox/xxx.json
```

结果里 `status` 的含义：

| status | 含义 | 后续 |
| --- | --- | --- |
| `confirmed` | 已确认，进入复习计划 | 无需操作 |
| `draft` | 置信度不足或判定不明 | 提示用户到「我的错题」复核 |
| `incomplete` | 题干残缺，**没有入库** | 提示重拍该题 |

### 6. 汇报

一句话说清：录了几题、几题待复核、几题要重拍。**不要**复述整段解析内容 —— 用户能在系统里看。

## 质量红线

1. **不编造**。图像没显示作答过程时，`errorAnalysis` 写"图像未显示作答过程，错因待补充"，并把 `confidence` 压到 0.6 以下。
2. **`errorAnalysis` 里不出现"可能是/也许是"**。出现即说明信息不足，按上一条处理。
3. **一道题看不清就标 `complete: false`**，不要猜题干。
4. `thinkingChain` 每步必须有实质正文，不要写"第一步：读题"这种空步骤。

## 禁止事项

- **不要把 Key 写进任何输出、文件或对话**；凭据文件的内容不要复述；
- 不要让用户在对话里粘贴 Key。若用户已经贴了，提醒他去「我的设备」撤销并重新生成；
- 不要修改 `~/.workbuddy/teach/` 下的凭据文件；
- 不要跳过 `ping` 与 `validate`。

## 失败处理

| 现象 | 处理 |
| --- | --- |
| `ping` 401 | 密钥无效/已撤销 → 让用户重新生成 |
| `ping` 连接失败 | 地址不对或不在同一局域网 → 检查 `teach.capture.json` 的 `baseUrl` |
| 上传 413 | 图片超过 8MB → 压缩后再传 |
| 上传 400 | 格式不支持（只收 png/jpg/webp）→ 转换格式 |
| 提交 400 | 按返回的 `items.N.xxx` 路径逐字段修正，重试不超过 2 次 |
| 提交 5xx | 不要连续重试；告诉用户服务端异常，图片已在库中，稍后重提解析即可 |
