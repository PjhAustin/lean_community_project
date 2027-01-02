# Lean Logic

Web 前端使用 HTML、CSS、TypeScript，Python FastAPI 负责 HTTP/JSON 接口，真实 Lean 4 REPL 通过子进程 stdin/stdout JSON 通信。

## 当前范围

- 章节选择器中，居中卡片放大，滑动结束自动吸附对齐；支持鼠标拖动、触控板、滚轮及触摸滑动，首尾有小幅阻力并回弹。保留关卡前置关系树和 Markdown 介绍侧栏。
- 关卡支持 `markdown`（纯讲解）、`tutorial`（分页翻卡教学）、`tree`（拖拽方法到目标）、`code`（受控证明代码输入）。
- 第 1.1 关 `level_01_1` 介绍类型与项，第 1.2 关 `level_01_2` 介绍命题与证明，第 1.3 关 `level_01_3` 介绍已知条件与证明目标，第 1.4 关 `level_01_4` 使用 `exact` 完成一步证明，第 1.4.1 关 `level_01_4_1` 用代码重写这一步。旧版树形证明和代码练习只保留在 [证明引擎测试目录](tests/fixtures/proof/README.md)。
- 所有关卡提供可切换的图鉴册与方法册，树形关卡默认方法册，侧栏可收起。两级图鉴中，`Type` 灰蓝、`Nat` 浅蓝、`Prop` 浅黄，均通过统一配置管理。
- 全局完成配置保持只读。完成教学、证明或代码关卡后，本次页面会话内显示「已完成」，刷新后恢复配置中的状态。

### 临时开放全部关卡

`config/chapters.json` 中的 `unlockAll` 设为 `true` 时，可以从关卡树直接进入任意关卡，原有前置关系和完成状态保留。直接进入代码关时，优先使用本次游玩的证明树。如果尚未完成前置证明，则使用关卡的 `testReferenceSteps` 生成只读示例树，仍由 Lean 验证。将开关设为 `false` 或删除该字段，重启服务并刷新页面，即可恢复正常解锁规则。

## 第 1.1 关　认识类型与项

第一页展示 `Type 1`、`Type`、`Nat`、`Prop` 的关系，按 `Type → Nat → Prop` 的顺序解锁翻卡；全部翻开后才能进入第二页。第二页增加 `a : Nat`、`p : Prop`，依次翻开后进入随堂练习。三题都作答后即可进入第 1.2 关。关系箭头始终从对象指向其类型。

项卡片继承对应类型的颜色，以虚线边框区分；配色仍来自 `config/colors.json`。文字、卡片、翻开顺序、关系及下一关入口配置在 `levels/level_01_1.json`。翻卡仅控制本次进入关卡的阅读顺序，不执行证明、不写入全局完成状态；重新进入恢复初始状态。

## 第 1.2 关　认识命题与证明

第一页通过「7 是奇数」和「8 是奇数」引入 `P : Prop`。第二页解释 `7 = 2 × 3 + 1` 如何证明 7 是奇数，再引入已知条件 `h : P`。关系图从 h 指向 P，再从 P 指向 Prop。

每页翻开一张卡片。在第二页点击「进入下一关」即可解锁并进入 1.3。

## 第 1.3 关　已知条件与证明目标

第一页介绍题目给出的已知条件 `h : P`。第二页对照 `h : P` 和证明目标 `⊢ P`。点击「进入下一关」即可解锁并进入 1.4。

## 第 1.4 关　直接证明（exact）

沿用上一关的 `h : P` 和目标 `⊢ P`。六步蒙版从第一次证明开始，前四步点击「下一步」，依次认识命题、已知条件和证明目标。最后两步按高亮区域操作，将 `exact` 放到目标右侧的短线上，再把 `h` 填入唯一的空位。Lean 自动检查 `exact h`，验证通过即完成本关。

## 第 1.4.1 关　用代码证明 P

从 1.4 的完成页或关卡树进入。引导第一步点击「下一步」，第二步点击方法册中的 `exact` 展开示例，自动进入第三步。点击「开始编写」结束引导。编辑区初始为空，玩家自行输入 `exact h`，点击「提交检查」或使用 Ctrl / ⌘ + Enter 验证。

## 第二章　使用已有条件

- 第 2.1 关 `level_02_1` 用倍数关系介绍 `P → Q`，再区分蕴含命题和它的证明 `h`。
- 第 2.2 关 `level_02_2` 直接进入证明树。前三步引导讲解 `h hp` 如何证明 `Q`，后三步引导玩家依次拖入 `exact`、`h` 和 `hp`。Lean 验证通过后结束引导。方法的 `initialArguments` 指定默认空位数，省略时为 1。

## 固定环境

- Python 3.13.17，FastAPI 0.121.3、Uvicorn 0.38.0、Pydantic 2.12.4。
- Node.js 24.21.0、npm 11.19.0、TypeScript 5.9.3（唯一前端构建依赖）。
- Lean `leanprover/lean4:v4.24.0`。
- REPL v4.24.0，提交 `8fff8552292860d349b459d6a811e6915671dc0d`。
- 安装版本固定于 `requirements.lock.txt`、`frontend/package-lock.json`、`lean/repl-version.json`。

## 安装与启动

先安装 Git、Node.js（含 npm）和 elan（提供 Lean/Lake）。首次下载工具链和依赖需要网络。macOS 用户安装 uv 后可直接双击仓库中的 `Start.command`，使用它自动打开的地址。如果 8000 端口已被占用，脚本会另选端口。

手动启动时，在项目根目录执行以下命令。前三行只需在首次配置或相应依赖变化后执行。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.lock.txt
.venv/bin/python scripts/setup_repl.py
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

手动启动后打开 <http://127.0.0.1:8000>。两种启动方式都会按锁文件检查前端依赖，缺失或不匹配时自动执行 `npm ci`，并校验 TypeScript 源码、构建配置和生成的 JavaScript。首次启动、旧版升级或文件损坏时自动编译。编译失败会停止启动，请查看终端报错。

### 拉取更新与日常编辑

- 执行 `git pull` 后，先用 Ctrl+C 停掉旧服务，再按原方式启动并打开本次显示的地址。这样后端和关卡配置也会一起更新。
- 仅修改 TypeScript 或 CSS 时刷新首页即可。首页会复查编译结果，编译出错时返回 503，修复后刷新重试。前端依赖变化时需要重启服务。
- 修改 JSON 配置或 Python 后重启服务。仅修改 Markdown 时重新打开对应介绍或关卡即可。
- `frontend/dist/` 和 `frontend/node_modules/` 是本机生成的目录，无需提交或互相复制。

详细编辑说明见 [手搓操作教学.md](手搓操作教学.md)。

## 配置与文件职责

| 文件 | 用途 |
| --- | --- |
| `config/chapters.json` | 章节顺序、节点、前置关系及 `completedLevelIds` |
| `levels/level_01_1.json` | 两页翻卡教学的文字、卡片、顺序和类型关系 |
| `levels/level_01_2.json` | 命题 P 和证明 h 的两页翻卡教学 |
| `levels/level_01_3.json` | 已知条件与证明目标的两页翻卡教学 |
| `levels/level_01_4.json` | 用 `exact h` 直接证明 `P` |
| `levels/level_01_4_1.json` | 用代码复现 1.4 的证明 |
| `levels/introductions/` | 各关卡的侧栏介绍 |
| `config/atlas.json` | 图鉴一级、二级条目及颜色引用 |
| `config/colors.json` | 分开管理类型、类别及界面颜色 |
| `frontend/components/lesson.ts` | 按关卡类型分派页面 |
| `frontend/components/tutorial.ts` | 两页翻卡、顺序解锁和类型关系图 |
| `frontend/components/proof-exercises.ts` / `live-tree.ts` | 题型分派、树形证明交互及代码输入框架 |
| `frontend/components/code-workspace.ts` / `split-workspace.ts` | 三栏代码工作区、Lean Info 和拖动分隔线 |
| `frontend/proof-memory.ts` | 当前页面内存中的已验证证明步骤，刷新清除 |
| `backend/code_adapter.py` | 封闭代码语法、引用树验证和真实 Lean 代码证明 |
| `frontend/components/method-book.ts` / `atlas.ts` | 方法册、拖拽数据和图鉴/方法切换 |
| `backend/tree_adapter.py` / `lean_session.py` | 受控步骤转 Lean、真实证明状态和最终证明检查 |
| `backend/models.py` / `level_loader.py` | 数据结构与配置完整性校验 |
| `backend/main.py` | HTTP 接口、Markdown 读取、预留证明提交及静态文件 |
| `backend/logic_adapter.py` / `lean_interface.py` | 已实现的受控标识符 `#check`、真实 REPL 通信和超时处理 |
| `tests/fixtures/check_level.json` | 原有基础模块与上下文，仅用于真实 Lean 回归测试 |

关卡 `kind` 允许 `markdown`、`tutorial`、`tree`、`code`。Markdown 关卡需配置 `markdownFile`，该路径相对于 `levels/`，禁止绝对路径及 `..`。翻卡关卡使用独立 `tutorial` 配置，不设置 `markdownFile`。
树形和代码框架允许暂不配置 `tree`、`code` 题目字段，此时明确显示未配置。配置题目时，必须引用存在的 Lean 上下文，且方法 ID 唯一。

前置关系位于同一章节，所有前置 ID 都在 `completedLevelIds` 中时节点可进入，无前置的节点可直接进入。启动时检查缺失引用、重复 ID 和循环依赖。

图鉴及类型卡通过 `visualTypeKey` 引用 `typeColors`，项卡通过 `colorSourceId` 引用对应类型卡，不比较 Lean 类型名称，不参与验证。

## 接口

| 接口 | 用途 |
| --- | --- |
| `GET /api/chapters` | 章节与只读完成状态 |
| `GET /api/levels/{id}` | 关卡配置 |
| `GET /api/levels/{id}/introduction` | Markdown 介绍 |
| `GET /api/levels/{id}/content` | Markdown 关卡正文 |
| `GET /api/atlas`、`GET /api/colors` | 图鉴和配色配置 |
| `GET /api/levels/{id}/tree/state` | 从 Lean 读取初始证明目标和上下文 |
| `POST /api/levels/{id}/tree/apply` | 提交 `targetId`、`methodId`、`arguments` 和此前的 `steps`，返回真实节点及诊断 |
| `POST /api/levels/{id}/code/reference` | 用 `steps` 重新验证本次引用的证明树并返回只读状态 |
| `POST /api/levels/{id}/code/check` | 受控证明体 `source` 与 `referenceSteps`，返回 Lean 目标和诊断；未配置模板仍不执行 |
| `POST /api/check` | 已有受控模块检查，只接受 `levelId`、`moduleId`，第一关翻卡不发起此检查 |

现有 `#check` 适配器只依据 Lean 诊断判定结果，不使用配置中的类型补齐或伪造输出。每次请求携带完整上下文并启动独立 REPL，超时终止、回收进程组。
Lean 不可用、超时或协议错误明确返回 503、504 或 502。没有模拟成功数据。

## 测试

```sh
npm --prefix frontend test
.venv/bin/python -m unittest discover -s tests -v
.venv/bin/python scripts/verify_checks.py
.venv/bin/python -m pip check
```

`verify_checks.py` 和 Lean 集成测试读取 `tests/fixtures`，保持原有 7 个基础模块的真实 Lean 检查覆盖。缺少 Lean 时测试失败，不跳过后宣称成功。

可选浏览器脚本使用环境中已有的 Playwright 和 Chrome，不引入项目依赖。先启动服务，再执行：

```sh
node tests/browser-smoke.cjs /path/to/existing/playwright/project
node tests/browser-tutorial.cjs /path/to/existing/playwright/project
node tests/browser-implication.cjs /path/to/existing/playwright/project
node tests/browser-navigation.cjs /path/to/existing/playwright/project
node tests/browser-chapter-carousel.cjs /path/to/existing/playwright/project
```

旧版证明引擎的浏览器测试使用单独的测试目录和端口 8001。在另一终端运行 `.venv/bin/python -m tests.proof_server`，然后执行以下测试。测试使用真实 Lean 检查证明，不向游戏添加关卡。

```sh
node tests/browser-proof-introduction.cjs /path/to/existing/playwright/project
node tests/browser-proof-guide.cjs /path/to/existing/playwright/project
node tests/browser-tree-proof.cjs /path/to/existing/playwright/project
node tests/browser-code-workspace.cjs /path/to/existing/playwright/project
```

章节滑动浏览器验证覆盖居中放大、自动吸附、首尾弹性阻力、拖动不误点击、键盘、窄屏对齐、触摸手势及减少动态效果偏好。

树形证明界面不再提供“提示”按钮或分级提示面板，关卡配置不再使用 `tree.hints`。蒙版教学引导及 Lean Info 保留。
