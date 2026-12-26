---
# synced-from: blog-export-v1
title: "accuracy 几乎没变，Capability 涨 +12.65：8 个实现、2752 道题的温度标定复盘"
description: "8 个实现、2752 题重算：ERQA Capability 最高 +12.65，correct 净差 2/400；复盘置信缺口、score Intelligence 税、集成失效与噪声地板。"
date: '2026-12-22'
series: "比赛复盘"
cover: "./cover.png"
coverAlt: "封面图：底座之外还能捡多少分？8 个实现、2752 道题同口径重算；底座选择带来 7–9 分 Capability 差距，温度后处理在 ERQA 上最高增益 12.65。"
tags:
  - "比赛复盘"
  - "模型评测"
  - "温度标定"
  - "多模态"
  - "机器学习"
categories: []
---

先说最反常的一组数字：choose1235 温度臂在 A3 端到端实测里，OpenDecisions accuracy 仍是 **81.46%**；ERQA accuracy 从 stock 矩阵的 43.0% 变成 42.5%，净 correct 只差 2/400 题，ERQA Capability 却从 **36.26 涨到 48.91**，净增 **+12.65**。

这组 choose 对照跨 910B2/A3，不能写成同机严格实验；真正同晚同硬件严格成立的是 clef——accuracy 双榜逐位一致，ERQA Capability 仍从 51.61 涨到 **62.28**，净增 **+10.67**。模型权重没换，推理计算图没有变快，也没有新增一次模型推理；改的只是输出概率分布的一层温度缩放。

这篇文章不是参赛成绩喜报，也不是外部队伍排行榜。它复盘的是一个赛后研究归档仓：围绕同一参赛账号 choose1235 的 8 个模型/实现变体，用同一套 harness 在 OpenDecisions 2352 题与 ERQA 400 题上做受控对照；两套题合计 **2752 道**。我想回答四个问题：为什么 accuracy 会看不见这笔收益；为什么同一个后处理在不同实现上差出一个量级；为什么“集成所有实现”的 oracle 空间存在却取不出来；以及，这些结论凭什么不是一次 lucky run。

## 先立契约：分数到底在问什么

| 项 | 本研究口径 |
|---|---|
| 研究对象 | 同一参赛账号 choose1235 的 8 个赛题模型/实现变体；不是外部参赛者排行榜 |
| 数据集 | OpenDecisions 2352 题（choice / noul / score）+ ERQA 400 道具身多模态多选 |
| 指标 | `Capability = (Intelligence + Calibration) / 2` |
| 核心环境 | 910B2 单卡、CANN 9.0.0、vLLM 0.30.0 + vllm-ascend 0.30.0；收官补 A3、CANN 9.2.0 |
| 证据 | 55 个实验证据目录、canonical predictions、统一 harness 与官方口径 scorer、跨启动噪声地板、四轮对抗性审查 |
| 边界 | 大赛投递通道已结束且未报名；结论以自测与归档研究为准，不写“官方评测成绩” |

accuracy 只问“选对没有”。Capability 多问了第二层：模型说“我有 90% 把握”时，是不是真的大约有九成会对。前者经过机会校正进入 Intelligence，后者进入 Calibration。

![Capability 计算机制：OpenDecisions 2352 题与 ERQA 400 题输入模型后，输出答案和概率分布；同一批概率分别进入 Intelligence 与 Calibration，最后按均值合成 Capability。](./01-01-capability-pipeline.png)

*图：指标机制。OpenDecisions 的 choice calibration 用 hard-tier top-label ECE，noul 用 P(yes) 的 ECE，score 同时看 top-level ECE 与 mean nRPS；ERQA 使用简化同构口径。*

这个指标设计是后面所有反转的钥匙。温度缩放可以完全不换答案，却改变概率分布形状；accuracy 自然看不见它，Calibration 看得一清二楚。离线重标定口径下，ERQA 的 Capability 变动 100% 来自 calibration(ECE)；服务端真实运行可能有少量 near-tie 翻转，所以正文仍写“实质不变”，不写严格不变。

## 先看底座：serving 机制为什么不是第一杠杆

把 7 个同时具备双榜核心口径的实现放进同一张图，右上角很干净：WeMM 与 d3 在 OpenDecisions 和 ERQA 上同时领先。

![七个双榜核心实现的 Capability 散点：横轴 OpenDecisions，纵轴 ERQA。WeMM 位于 86.85/65.74，d3 位于 84.56/63.02；clef 为 74.30/51.61，W8、GEV、denglu、choose 集中在左下。](./02-01-implementation-matrix.png)

*图：核心矩阵散点。JEV-35B 因 177 双物理 910B2 TP2 口径没有核心矩阵 OD 行，不进这张图；图中每点都是同 harness 的全量实测，不是外部排行榜。*

最终报告的第一层结论是：**底座选择决定 7–9 个 Capability 点，远大于传统 serving 性能机制收益。**这句话容易被误读成“工程优化没用”，但实测否定的是特定软硬件栈和负载形态下的几条 serving 路线，不是泛泛的工程优化。

在 910B2 + CANN 9.0 上，否定链非常硬：

| 方向 | 实测结果 | 为什么当时不成立 |
|---|---|---|
| 图模式 | 能启动，PIECEWISE 捕获 11 图；性能零收益，ERQA accuracy −17pp，OD −3.0pp | 八实现 output_tokens 全为 0，全是 pooling/分类式架构，成本集中在 prefill，碎片图没有 decode 杠杆；chunked prefill 还会破坏 mamba/GDN 循环状态或长 prompt 隐藏状态 |
| prefix caching | 无法启动 | mamba align cache 硬依赖 chunked prefill，而后者已经在精度上被否定 |
| fusion kernel | 不可用 | 需要 CANN 9.1+ 符号 `aclrtCtxGetCurrentDefaultStream`，当时环境是 CANN 9.0.0 |
| GDN 原生算子入图 | 不可用 | 需要 CANN 9.1 的 `npu_chunk_gated_delta_rule` |

这不是“图模式普遍无用”。到 A3 + CANN 9.2 上，clef 起服时 GDN 原生算子和 whole-graph 已实测解锁。结论必须绑定环境：**在 910B2 + CANN 9.0 + vLLM 0.30 上，参赛仓出厂 eager + 全关配置不是保守，而是当时唯一正确解。**

于是问题被迫换了一个方向：如果运行时机制没有收益可拿，分数还能从哪里来？答案藏在输出概率本身。

## 为什么 accuracy 看不见温度收益

温度缩放的数学很小：

```text
p'_i = p_i^(1/T) / Σ_j p_j^(1/T)
```

`T>1` 时分布被软化。因为每个概率都经过同一个单调变换，最大概率的位置不变，所以 argmax 在数学上不变。换一个二分类直觉例子：原预测是 `(0.90, 0.10)`，T=2 后变成 `(0.75, 0.25)`；答案仍然是第一类，但“我很确定”的程度从 90% 降到了 75%。如果这类题真实命中率本来就接近 75%，校准反而更好。

这就是 accuracy 的盲区：**它只保留 argmax，丢弃整个概率分布。Capability 没有丢。**

![五个实现的温度标定端到端收益：ERQA 上 denglu +11.73（910B2）、choose1235 +12.65（A3）、clef +10.67（A3），WeMM 与 d3 只涨 1.55–4.28（910B2）；OpenDecisions 上普遍更小。](./03-00-temperature-gain.png)

*图：端到端实测收益，不是离线拟合外推。WeMM 的 ERQA 收益区间为 +3.53 至 +4.28，取决于是否使用模态温度分派；denglu/WeMM/d3 是 910B2，choose/clef 是 A3；跨硬件只比较机制方向，不比较性能。*

最刺眼的是幅度差：choose1235 ERQA +12.65、denglu +11.73、clef +10.67；WeMM 只有 +3.53 到 +4.28，d3 只有 +1.55。OpenDecisions 上也存在同样排序，只是幅度更小：denglu +5.10、choose +4.24、clef +2.06、d3 +1.28、WeMM +0.72。

同一个数学变换，为什么收益差一个量级？

## 为什么 score 题会收一笔 Intelligence 税

先把一笔容易被“argmax 不变”遮住的账拆开。OpenDecisions 的 score 题不是普通选择题：scorer 用概率分布的期望等级 `E[level]` 与 gold 的 nMAE 衡量 Intelligence，同时用 nRPS 参与 Calibration。温度不改 argmax，却会改变整个分布形状，因此可能移动 EV。也就是说，OD 上的温度收益不是“纯 Calibration”，而是 Calibration 收益与 Intelligence 税/红利合成的净额：

| 实现 | Δ Calibration | Δ Intelligence | Δ Capability | Δ score nMAE |
|---|---:|---:|---:|---:|
| WeMM | +1.61 | −0.16 | +0.72 | +0.0041 |
| d3 | +2.57 | −0.00 | +1.28 | +0.0001 |
| denglu | +11.42 | −1.23 | +5.10 | +0.0267 |
| choose | +9.62 | −1.15 | +4.24 | +0.0285 |
| clef | +3.80 | +0.32 | +2.06 | −0.0083 |

`Δ score nMAE` 为正表示期望等级离 gold 更远，为负表示变好。choose/denglu 的 Calibration 涨得很猛，但同时交出了 1 分上下的 Intelligence 税；clef 反过来，score 用 T=0.9 轻微锐化，nMAE 从 0.4021 改善到 0.3938，Intelligence 不但没亏还小涨。这就是“score 偏好低温或 ≤1”的机制根源：它不是一条经验玄学，而是因为 score 题的分布形状本身参与能力分。

所以更准确的说法是：**温度收益的主引擎是校准，但 OD 总账必须拆开 Intelligence 与 Calibration；不能只看 Capability 净额。**ERQA 没有 score 题型，账目更干净。choose 的 ERQA 分解是 Calibration +25.96、Intelligence −0.67，最后 Capability +12.64；clef 同机严格臂是 Calibration +21.34、Intelligence 0，最后 +10.67。标题里的最大收益确实主要由校准拉动，而不是答案能力突然变强。

## 为什么 OD 过度自信只能解释一半

第一层答案在置信度结构里。定义一个很朴素的指标：

```text
OCI = 平均置信度 − 实际准确率
```

OCI 大于 0，说明模型平均而言说得比做得更自信；小于 0，则是欠自信。OD choice 题上的排序是：

| 实现 | OD OCI | 后续温度状态 |
|---|---:|---|
| denglu | 0.086 | ERQA +11.73 |
| choose | 0.078 | ERQA +12.65 |
| JEV-35B | 0.061 | OD 交叉验证 −0.38，未端到端闭环 |
| clef | 0.053 | ERQA +10.67 |
| GEV | 0.042 | OD 交叉验证 −0.60，未端到端闭环 |
| WeMM | 0.029 | ERQA +3.53 至 +4.28 |
| d3 | 0.025 | ERQA +1.55 |
| W8 | −0.032 | OD 无额外收益；ERQA 要单独看 |

只看五个完成端到端验证的实现，OCI 的确解释了收益大小：denglu/choose/clef 高，WeMM/d3 低。但如果把这句话写成普遍规律，就会过度外推。JEV-35B 的 OCI 比 clef 还高，OD 半样本交叉验证增益却是 −0.38；GEV 也是负的。OCI 是一个有用的候选先验，不是充分条件。

更关键的追问是：**为什么一个 OD choice 上算出来的标量，本来就不该完整预测 ERQA？**因为校准不是模型身上唯一的固定常数，它依赖数据集难度和输出分布。直接看 stock canonical 输出在 ERQA 自己的置信缺口，结构清楚得多：

| 实现 | ERQA accuracy | 平均最高置信 | 置信缺口 | 端到端 ERQA 增益 |
|---|---:|---:|---:|---:|
| WeMM | 61.50% | 0.686 | +0.071 | +3.53 至 +4.28 |
| d3 | 58.25% | 0.662 | +0.079 | +1.55 |
| clef | 50.88%* | 0.663 | +0.154 | +10.67 |
| GEV | 30.75% | 0.464 | +0.156 | 未闭环 |
| JEV-35B | 49.00% | 0.710 | +0.220 | 未闭环 |
| W8 | 34.00% | 0.567 | +0.227 | 未闭环 |
| choose | 43.00% | 0.680 | +0.250 | +12.65 |
| denglu | 43.00% | 0.681 | +0.251 | +11.73 |

\* clef 的 canonical ERQA 有效 predictions 是 397/400；表中 accuracy 按同一 canonical 口径，和核心矩阵全量口径 50.50% 略有分母差。

这张表才把机制补齐：choose/denglu 的 ERQA 平均最高置信比实际准确率高出约 0.25，温度能拿回一大块校准分；WeMM/d3 的缺口只有 0.07–0.08，收益自然小。clef 处在中间，实测增益也大——这同时提醒我们，置信缺口解释方向和量级结构，不是可写成线性公式的充分预测器。

W8 是最好的反例。它在 OD 上 OCI 为负，因为出厂 T=1.95 已经把文本概率打软；但单卡 ERQA accuracy 塌到 34.0%，平均最高置信仍有 0.567，缺口 +0.227。同一个出厂温度不可能同时校准两个答题准确率相差 46.1pp 的数据集（OD 80.10% vs ERQA 34.00%）。离线 ERQA 扫描甚至显示，在 canonical 输出上再施加 T=3.0，cap 33.26→53.92、半样本交叉验证为正，NLL/Brier 的最优点也偏向高温；但它没有端到端闭环，且 W8 单卡多模态链路已经确认退化，所以这笔收益不能计入正文主线。这个反例不是否定温度，而是否定“拿一个数据集上的 OCI 给所有数据集开同一帖药”。

更直接的证据来自 129 道带真值概率 `target_probs` 的 calibration 题。各实现 argmax 命中率其实不低，77.5%–93.8%；但预测分布和真值分布的 mean TVD 仍高达 0.185–0.282。也就是说，模型常常知道“哪个结果最可能”，却系统性夸大“有多可能”。TVD 随温度升高单调下降，验证了结构性锐化；但 T=2 后仍有 0.109–0.205 的残余距离，说明温度只是低阶校正，不是完整真值校准。

所以边界要写成三层闸门，而不是一句“温度有效/无效”：先证明**目标数据集上**确实存在置信缺口；再用 holdout 证明温度能迁移；最后端到端复核。GEV/JEV-35B 的 OD 交叉验证为负，ERQA 也未完成端到端复核；W8 在 OD 与 ERQA 上方向相反。所有温度又都是在公开 benchmark 上拟合的，隐藏集外推不保证；工程落地必须做成可配置开关，换底座、换数据集都要重扫。

## 为什么温度再高，也抹不掉底座差距

如果温度只是恢复“说准”的分，它就不能替代“答对”的能力。把校准后的弱实现和未校准的最强实现放在一起，这一点非常清楚：

| 实现与状态 | OD Capability | ERQA Capability |
|---|---:|---:|
| choose1235 原始 | 74.67 | 36.26 |
| choose1235 温度后 | 78.91 | 48.91 |
| WeMM 原始 | 86.85 | 65.74 |
| WeMM 温度后 | 87.57 | 70.02 |

choose 在 ERQA 上拿了 +12.65，仍比 WeMM 原始分低 16.83；OD 上拿了 +4.24，仍比 WeMM 原始分低 7.94。温度能把概率分捡回来，却不能凭空补上 Intelligence。

那 WeMM 的底座优势具体在哪里？深挖不是一句“模型更强”就结束。OD 头对头里，WeMM 对 d3 的净差是 56 题，正好对应 accuracy 差 +2.38pp；其中 **68% 净胜集中在 hard tier**。WeMM-only 胜题平均 538 token，d3-only 胜题 451 token；multilingual 是 WeMM-only 第一 family（23/98，对 d3-only 只有 5/42）；score 题也更占优（32/98 vs 16/42）。陷阱答案上，WeMM 中陷阱率 7.9%，d3 11.0%，其余多在 12.7%–14.2%。

ERQA 的结构也类似：WeMM 的 Pointing 题型 88%，d3 74%，denglu/choose 50%；WeMM 对 d3 的优势核心在多图题（52.2% vs 45.1%，+7.1pp；单图只差 +1.8pp）。同时边界也在：Multi-view/Other 所有实现都不超过 41%，Trajectory 上 d3 67% 反超 WeMM 65%。

所以更准确的说法不是“WeMM 全面碾压”，而是：**WeMM 在长题、高判分难度、多语言、score 精度、抗陷阱和视觉定位这些困难维度上结构性领先。**底座决定能力上限，温度决定概率分能拿回多少。顺序不能反。

## 为什么 oracle 空间存在，集成却取不出来

八实现放在一起，还有一个诱人的想象空间：它们错的题并不完全一样。OD 上如果任一实现答对即算对，oracle 上限是 **96.56% accuracy**，比 WeMM 单实现 89.71% 高 6.85pp；ERQA 八实现共同覆盖 397/400 题，oracle 是 88.41%，同题集 WeMM 单实现 61.71%（核心矩阵全量口径 61.50%）。错误互补性确实存在。

但 oracle 有答案键，线上没有。无答案键时最直觉的办法是逐题选“最自信”的实现，结果反而崩掉：

| 机制 | OD | ERQA | 读法 |
|---|---:|---:|---|
| oracle accuracy（有答案键，仅证互补） | 96.56% | 88.41% | 理论上限，不是可达方案 |
| WeMM 单实现 accuracy | 89.71% | 61.71% | 强单实现参照；ERQA 为 oracle 同题集 |
| max-confidence 逐题路由 Capability | 77.38 | 38.53 | 远低于强单实现 |
| WeMM 单实现 Capability | 86.85 | 65.74 | 同指标对照 |

为什么“谁自信听谁”会输？因为跨实现置信度不可比。denglu/choose 这类高 OCI 实现，即使在错题上也敢说得很满；max-confidence 路由会把选择权交给最过度自信的弱实现。温度标定本身已经证明了这一点：不同实现的概率尺度根本不在同一张尺子上。

概率平均集成也没有救场。把 Intelligence 与 Calibration 再拆开，机制比“稀释”两个字更具体：

| 概率平均对象 | Δ Intelligence | Δ Calibration | Δ Capability |
|---|---:|---:|---:|
| WeMM+d3 | −0.45 | +1.05 | +0.30 |
| WeMM+d3+clef | −3.64 | +1.25 | −1.20 |
| 八家全集成 | −8.48 | −2.99 | −5.74 |

最强两家的平均确实更稳：Calibration 提高 1.05，但 Intelligence 已经小亏 0.45，净收益只有 +0.30，噪声级。再加入 clef，校准只多涨 0.20，Intelligence 却多亏 3.19；八家全平均时，连 Calibration 也被弱实现拖回去。原因很朴素：**算术平均不是 oracle 选择。oracle 可以只保留正确答案，概率平均却必须同时吃下每个实现的错误概率质量。**正确集合还高度重叠：OD 上 WeMM/d3 的 correct-set Jaccard 是 0.935，denglu/choose/W8 同族在 0.918–0.952；真正互补的残余差异，在无答案键时并不能被置信度可靠指认。

ERQA 同方向：WeMM+d3 是 66.94，八家全集成 64.53；加入更多实现后 accuracy 也从 60.96% 降到 55.92%，同样没有实用意义。

口径注：上表 ERQA 的 oracle 与 accuracy 按 397 道共同覆盖题；Capability 行仍按核心矩阵全量口径对照，分母差异很小，不改变方向。

这不是“集成学习普遍无用”的大结论，而是这个矩阵里的硬边界：**互补知识存在，但没有答案键、置信度又不可比时，路由和平均都拿不出来。**是否能先做跨实现校准再路由，是一个新实验；本仓没有端到端验证，不能回填结论。

## 为什么这些效应不是噪声

这套研究最值钱的，不只是几个大数字，而是数字前后的测量地板。

![Jev 决策模型研究证据链：8 个实现、双数据集 2752 题的同口径输入；55 个实验目录归档 predictions 与日志；跨启动 argmax 翻转 0/2352（单卡 eager、OD 对照）；4 轮对抗性审查包括 hash、scorer 重算和口径边界。](./04-01-evidence-map.png)

*图：证据链。实验目录只增不改；发现口径错了就追加修正，不原地涂改证据。*

单卡 eager 下，WeMM run1 vs run6、d3 full vs rep 的 OD accuracy 跨启动漂移都是 **0.000pp**，argmax flip 是 **0/2352**，Capability 漂移只有 0.028/0.014。分布级噪声也量过：OD 跨启动概率 TVD p50=0.0000、p99=0.0048、max=0.0223；温度机制本身带来的 TVD 约 0.1，是 OD 噪声地板的 20–100 倍。ERQA 多模态路径噪声更大，p50=0.0047、p99=0.0506、max=0.0691，但仍低于机制效应。

“accuracy 实质不变”也不是一句数学口号。WeMM v4 vs stock 全程只有 **1/2352** 的 argmax 翻转，发生在 top2 margin=0.0098 的题；全体 margin 中位数是 0.9961。这是 near-tie 浮点噪声，不是系统性语义改变。这里还有一个必须拆开的口径：clef 是同晚同硬件严格对照，accuracy 双榜逐位一致；choose 的最高 +12.65 则混有 910B2/A3 与跨天因素，只能写实质不变——OD aggregate 一致，ERQA 43.0%→42.5% 是净 correct 差 2/400 的噪声级变化，不等于逐题只改了 2 题。实验索引里“choose accuracy 逐位一致”的简写不能按严格事实引用；本文按第三轮对抗性审查的明细口径写。

拟合也不是看一眼训练分数就宣布胜利。clef 的 holdout 预测 OD 增益 +2.03，端到端实测 +2.06；离线预测误差控制在 0.3 以内。补丁数学还做过严格对照：clef 控制组 noul T=1.0 在 586/586 题上与 stock 偏差精确为 0，choice T=1.5 最大偏差 0.0046，属于 probs 输出截断级。最后 A3 数据经四轮对抗性审查：远端文件存在性和 md5 对账 90/90 一致，四个相关实验的 eval_summary 用官方 scorer 重算后 OD cap/INT/CAL 偏差为 0。

这就是为什么我敢把 +12.65 写进标题：它不是“某次跑分变高”，而是机制、离线预测、端到端复核、噪声地板和归档审计同时闭合。

## 这套结论能带走什么，不能带走什么

能带走的是一套评测决策顺序：

1. **先拆指标，再谈优化。** accuracy、Intelligence、Calibration、Capability 不是一回事；指标丢弃了什么，什么就可能成为隐藏收益。score 题的期望分数还提醒我们：Capability 净增不能默认全记在 Calibration 上。
2. **先量噪声地板，再解释效应。** 不知道跨启动漂移时，+0.3 和 +3 都可能只是讲故事。
3. **输出概率也是资产。** 如果系统返回分布，不要只看 argmax；先看 ECE、TVD、Brier、OCI 这类校准结构。
4. **温度先在目标数据集上证过自信，再上开关。** OD OCI 只是候选信号，ERQA 要看自己的置信缺口；拟合必须留 holdout，线上必须可配置。
5. **跨模型置信度不可直接比较，概率平均也不是 oracle。** max-confidence 路由前要先统一概率尺度；算术平均会吃下错误概率质量，强集成也必须拆 Intelligence 税。
6. **serving 结论绑定软硬件和负载形态。** 910B2/CANN 9.0 的否定，不能外推到 A3/CANN 9.2；prefill 主导的 pooling 任务，也不能套 decode 主导生成任务的直觉。

不能带走的是几个过度泛化：这不是外部排行榜；温度不是无条件的通用增益；oracle 上限不是可达收益；WeMM 也不是所有题型都最强。最重要的是，公开 benchmark 上拟合出来的温度，面对隐藏集仍是一种分布外风险。它值得做，但必须按“可回滚、可重扫、可验证”的工程开关做。

这场复盘最终改变我的，不是多知道了一个 softmax 技巧，而是换了一个看模型输出的角度：**答案只是分布的脊线，校准才是分布的体态。只盯着脊线，会看不见整整一层可验证、可测量、有时几乎零成本的分数。**

## 附录 A：八实现核心矩阵

JEV-35B 因 177 双物理 910B2 TP2 口径在核心矩阵中只列 ERQA；“温度后”列是能端到端验证的最好口径，不是每个实现都有同配置扫描。

| 实现 | OD acc / cap | ERQA acc / cap | 温度后验证值 |
|---|---:|---:|---|
| WeMM-JEV-27B | 89.71% / 86.85 | 61.50% / 65.74 | OD 87.57 / ERQA 70.02 |
| d3-27B | 87.33% / 84.56 | 58.25% / 63.02 | OD 85.84 / ERQA 64.57 |
| denglu Jev-Omni | 81.42% / 75.12 | 43.00% / 36.90 | OD 80.22 / ERQA 48.63 |
| GEV-26B | 80.36% / 75.20 | 30.75% / 38.23 | 未端到端测 |
| choose1235 Jev-Omni | 81.46% / 74.67 | 43.00% / 36.26 | A3 温度后 OD 78.91 / ERQA 48.91 |
| W8 Jev-Omni | 80.10% / 78.18 | 34.00% / 33.26 | 出厂已含 T=1.95 |
| JEV-35B（177 双卡 TP2） | — | 49.00% / 43.96 | 未端到端测 |
| clef-27B（A3） | 80.87% / 74.30 | 50.50% / 51.61 | OD 76.36 / ERQA 62.28 |

## 附录 B：温度端到端验证台账

| 实现 | 硬件 | OD cap 增益 | ERQA cap 增益 | 关键边界 |
|---|---|---:|---:|---|
| WeMM | 910B2 | +0.72 | +3.53 至 +4.28 | 低 OCI，收益最小；v4 OD 87.57 与离线预测 87.58 几乎重合 |
| d3 | 910B2 | +1.28 | +1.55 | 离线预测误差 ≤0.06 |
| denglu | 910B2 | +5.10 | +11.73 | 高 OCI，收益大 |
| choose1235 | A3 | +4.24 | +12.65 | CV 预测区间命中；accuracy 实质不变，跨硬件口径 |
| clef | A3 | +2.06 | +10.67 | holdout 预测 +2.03，实测 +2.06 |

## 附录 C：集成与 oracle 对照

| 机制 | OD cap / acc | ERQA cap / acc | 判读 |
|---|---:|---:|---|
| oracle（任一实现答对） | 96.56% acc | 88.41% acc | 只证明错误互补存在 |
| max-confidence 逐题路由 | 77.38 cap | 38.53 cap | 被跨实现不可比置信度拖垮 |
| WeMM 单实现 | 86.85 cap / 89.71% acc | 65.74 cap / 61.50% acc（oracle 同题集 61.71%） | 强单实现参照 |
| WeMM+d3 概率平均 | 87.15 cap | 66.94 cap | 只比 WeMM 高噪声级收益 |
| 八家全概率平均 | 81.11 cap | 64.53 cap | 弱实现稀释 |

版本口径：oracle、max-confidence 与集成分布小数按 2026-12-08 A3 收官后重生成的 `analysis/deep-mining-report.txt`；`docs/FINAL-REPORT.md` §10 保留前一轮近似值（如 max-conf 77.32/38.62、八家集成 81.31、ERQA oracle 88.25），差异来自收官数据更新，方向一致。

## 附录 D：证据索引

| 证据 | 位置 | 本文用途 |
|---|---|---|
| 权威报告 | `docs/FINAL-REPORT.md` | 矩阵、温度终态、测量地板、结构性否定 |
| 跨实现深挖 | `analysis/deep-mining-report.txt` | OCI、TVD、oracle、集成、WeMM 优势结构 |
| OD 温度扫描 | `analysis/temperature-scan-results.txt` | 半样本交叉验证、GEV/JEV35B 负增益边界 |
| ERQA 温度扫描 | `analysis/erqa-temperature-scan.txt` | 最优温度不可跨数据集搬运、W8 反向反例 |
| ERQA canonical predictions | `experiments/*/erqa_predictions.jsonl` | mean max prob、置信缺口与题型结构重算 |
| 置信缺口复算产物 | `research/erqa-confidence-gap-2026-12-22.json` | 本文新增的 ERQA 置信缺口表；生成脚本在 `tools/` 下 |
| 温度收益分解复算产物 | `research/temperature-decomposition-2026-12-22.json` | OD/ERQA 的 Intelligence、Calibration、Capability 与 score nMAE delta |
| 实验索引 | `experiments/INDEX.md` | 55 个证据目录与 A3 收官入口 |
| 官方 scorer 复现 | `experiments/full-b1-audit/score.py` | Capability/Calibration 口径 |
| 温度工具 | `tools/temperature_calibration.py` | `p^(1/T)` 归一化、分题型拟合与可配置开关 |
| 赛后事实口径记录 | `facts.md`（赛后校对留档） | 写作禁区、数字口径与证据强度 |
