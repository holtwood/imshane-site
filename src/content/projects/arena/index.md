---
title: "holtwood-arena"
description: "比赛与 benchmark 归档：CANN Ascend、FlagOS、Kunpeng、Muse，以及公开的 race 性能实验室；私有赛事工作区不因比赛结束自动公开。"
date: "2026-11-06"
order: 8
status: "active"
tags: ["Competition", "Performance", "CANN", "Kunpeng"]
repoURL: "https://github.com/holtwood-arena"
---

## Overview

holtwood-arena 是比赛与 benchmark 的归档组织。它承载两类东西：赛期工作区，以及赛后可以公开的性能证据与复盘。

比赛在这里不是奖状墙，而是一种强制约束：固定题面、固定输入、固定评测口径，逼着人把“我觉得更快”变成“在同一条件下可复现地更快”。

## 2026 记录

- **CANNJudge / Ascend 910B2**：CANN 2026 电力行业算子专场 10 题、十月天梯赛 4 题，以及早期 CANN 挑战赛。工作区私有，保留题面来源、实现、测量与赛后复盘。
- **Kunpeng HPC**：S2 FP32 二维卷积优化（公开；x86 本地验证，鲲鹏平台未复测）；S3 OpenFOAM 静态研究（公开；未参赛、未上机，已归档）。
- **FlagOS S2**：SGLang 算子优化与 MiniCPM5-2B 推理吞吐工作区。MiniCPM 题经官方 ZIP 独立复验：天数智芯 BI-V150 平均吞吐 +214.13%、沐曦 C500 +12.81%（精度均 95.24%）；SGLang 七芯片算子题队分第 5 名（七芯平均加速比 2.3948×）。完整复盘：[《FlagOS S2 完整复盘：先找对路径，吞吐才翻倍》](/blog/flagos-s2-retrospective/)。
- **Muse Spark Open Kernel Challenge**：kernel 与 serving 赛道工作区（816B 模型、8×H200、356 支队伍）。serving 终榜 1.0383×、280 名开外，成绩不漂亮，但赛后全部方案开源，每个判断错误都能拿标准答案对照——包括被我当成硬件极限、实则被公开榜 4.08×/3.97× 证伪的执行路径误判。完整复盘：[《Muse Spark 完整复盘：我以为的硬件上限，不是上限》](/blog/muse-spark-retrospective/)。
- **CHIP 2026 评测一 / PatientPheX**：医疗病例全文表型抽取（赛后复现，不计奖项排名）。从首投 0.6111 到最高 0.6587（B 榜第 37，公开第一 0.7389），涨得最多的那次提交没有换模型；四条深度学习路线全部按事先定的止损线停掉。完整复盘：[《PatientPheX 完整复盘：80 篇医学长文里，分数主要涨在哪一步》](/blog/patientphex-retrospective/)。

## 公开入口

- [perf-race-lab](https://github.com/holtwood-arena/perf-race-lab) — Speed Demon / 1BRC / PPC / DIMACS / AHC 性能实验室
- [kunpeng-s2-conv](https://github.com/holtwood-arena/kunpeng-s2-conv) — 卷积优化的单变量归因与方法论
- [kunpeng-s3-openfoam](https://github.com/holtwood-arena/kunpeng-s3-openfoam) — OpenFOAM 静态研究存档

## Boundary

私有赛事仓只用于个人与协作团队的赛事记录；公开页面不复制账号、提交记录、榜单快照或未脱敏题面。性能数字只在记录的硬件与软件版本下成立，不跨平台外推。
