# NodeFlow — 通用节点工作流引擎与多视图结构化工作台

> A local-first, general-purpose Node Workflow (DAG + FSM) Engine & Multi-View Structured Workspace built with React 19, TypeScript, and Vite.

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6.svg)
![React](https://img.shields.io/badge/React-19-61DAFB.svg)
![Vite](https://img.shields.io/badge/Vite-6-646CFF.svg)
![CI](https://github.com/Columbinagi/nodeflow/actions/workflows/ci.yml/badge.svg)

NodeFlow 是一个不绑定特定行业或生态的**通用节点工作流引擎 + 多维表格式结构化数据底座**。开箱即用支持本地浏览器 `IndexedDB` 持久化与交互，并预留了向 Fastify + Drizzle + 本地单文件 SQLite 零重写演进的仓储抽象层。

## ✨ 核心特性

- **统一节点流（DAG）与状态流（FSM）双模式引擎**：同时支持多活并行、条件分支、虚线并行分组与「执行节点 + 阶段门节点（含未通过拦截与退回规则）」；内置强状态不变式自动收敛、交付物 I/O 接力闭环、单人并签 / 多人会签 / 自动完成与级联回滚。
- **纯 TypeScript 确定性流程图画布引擎**：自研零重型图库依赖的分层拓扑布局、五次缓动平滑 S 曲线、跨列避让布线、固定比例缩放与触控板平移/捏合交互；前后台 100% 共用同一画布渲染组件与布局算法。
- **多维结构化数据底座与多视图**：基于统一 `ViewQuery` 投影接口，实时驱动：
  - **多维表格**：冻结列、拖拽调宽、嵌套筛选/分组/排序、行内编辑、流程投影列、批量操作与 CSV 导出；
  - **看板视图**：分组拖拽真实改值并校验流转约束；
  - **甘特时间轴**：日 / 周 / 月刻度切换、节点流子行展开、拖拽改排期与包络重算。
- **可视化后台空间配置中心**：工作项类型、13+1 种自定义字段（不可变 `fieldKey` / `optionId`）、页面布局编排与 Tab 自锁静态校验、流程规则画布编排与不可变版本发布、回收站与 JSON 快照导入导出。
- **本地优先架构（Local-first）**：核心领域模型、校验管线、布局算法与状态机全部沉淀在无副作用的纯函数包 `packages/domain` 中，与 UI 渲染层彻底解耦。

## 🖼 界面预览

| 工作项详情 · 节点流画布与内联工作台 | 看板视图 · 拖拽流转 |
| :---: | :---: |
| ![NodeFlow 节点流详情页](docs/assets/nodeflow-detail.png) | ![NodeFlow 看板视图](docs/assets/kanban-view.png) |

| 甘特时间轴 · 多级排期与包络 | 后台流程编排器 · 共用单画布引擎 |
| :---: | :---: |
| ![NodeFlow 甘特视图](docs/assets/gantt-view.png) | ![NodeFlow 后台流程编排](docs/assets/admin-flow-editor.png) |

## 🚀 快速开始

### 环境要求

- `Node.js >= 22`
- `pnpm >= 9`

### 安装与启动

```bash
git clone https://github.com/Columbinagi/nodeflow.git
cd nodeflow
pnpm install
pnpm dev
```

浏览器打开 `http://127.0.0.1:5173` 即可直接体验内置演示工作区（数据保存在本地浏览器 `IndexedDB` 中，支持右上角一键重置演示数据）。

### 类型检查、测试与构建

```bash
pnpm typecheck
pnpm test
pnpm build
```

## 📁 工程结构

```text
nodeflow/
├── packages/
│   └── domain/          # 纯 TS 领域模型、Zod Schema、DAG/FSM 引擎、ViewQuery、布局算法与仓储契约
├── apps/
│   └── web/             # Vite + React 19 SPA 前后台工作台（多维表格 / 看板 / 甘特 / 节点流画布 / 配置中心）
└── docs/
    └── assets/          # 展示截图
```

> 规划中的 `apps/server`（Fastify + Drizzle + 本地单文件 SQLite）将在 M2 阶段接入，通过替换 `IRepository` 实现零页面重写切换。

## 🗺 演进路线（Roadmap）

- [x] **M1 · 前端可交互工作台**：工程底座、纯函数领域引擎、自研确定性画布、多维表格 / 看板 / 甘特、后台空间与流程配置中心、`IndexedDB` 本地持久化
- [ ] **M2 · 本地持久化后端**：`apps/server`（Fastify + Drizzle + SQLite）、服务端强校验管线与鉴权、`StorageAdapter` 本地附件存储、`HttpRepository` 无缝切换
- [ ] **M3 · 数据治理与效率增强**：模板版本升级 Diff 保护、实例批量 Excel 导入、临期/超期站内提醒与检索增强

## 📄 开源协议

本项目基于 [MIT License](LICENSE) 开源。
