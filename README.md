# Lean Logic

Web 前端使用 HTML、CSS、TypeScript，Python FastAPI 负责 HTTP/JSON 接口，真实 Lean 4 REPL 通过子进程 stdin/stdout JSON 通信。

## 当前范围

- 章节选择器中，居中卡片放大，滑动结束自动吸附对齐；支持鼠标拖动、触控板、滚轮及触摸滑动，首尾有小幅阻力并回弹。保留关卡前置关系树和 Markdown 介绍侧栏。
- 关卡支持 `markdown`（纯讲解）、`tutorial`（分页翻卡教学）、`tree`（拖拽方法到目标）、`code`（受控证明代码输入）。
- 第一关 `level_01` 为两页翻卡教学：认识类型、认识项；第二关 `level_02` 为真实 Lean 树形证明题，初始目标 Q；第 2.1 关 `level_02_1` 将本次证明树与代码输入、Lean Info 并列显示。
- 所有关卡提供可切换的图鉴册与方法册，树形关卡默认方法册，侧栏可收起。两级图鉴中，`Type` 灰蓝、`Nat` 浅蓝、`Prop` 浅黄，均通过统一配置管理。
- 全局完成配置保持只读；本次通过第二关后临时解锁 2.1，刷新清除。部署不在当前范围。

## 第一关：认识类型与项

第一页展示 `Type 1`、`Type`、`Nat`、`Prop` 的关系，按 `Type → Nat → Prop` 的顺序解锁翻卡；全部翻开后才能进入第二页。第二页增加 `a : Nat`、`p : Prop`，依次翻开后才能进入第二关。关系箭头始终从对象指向其类型。

项卡片继承对应类型的颜色，以虚线边框区分；配色仍来自 `config/colors.json`。文字、卡片、翻开顺序、关系及下一关入口配置在 `levels/level_01.json`。翻卡仅控制本次进入关卡的阅读顺序，不执行证明、不写入全局完成状态；重新进入恢复初始状态。

## 第二关：证明 Q

树形关卡的通用界面不提供“代码预览”，完成卡只展示验证结果和操作入口，不展示完整证明代码。以后新增树形关卡沿用这一规则。

进入证明界面后显示七阶段蒙版引导：开始证明、P/Q 命题、h 蕴含证明、hp 证明、拖入一个空位的 apply、将 h 拖入 apply 的空位、提示依据 hp 自行证明 P。前四步点击“下一步”，第五步拖入 apply 后进入第六步；Lean 确认 apply h 生效并返回新目标后进入第七步，显示 P 与 hp : P；点击“开始尝试”结束蒙版，由玩家自行选择下一步。引导完成的 `Q → apply h → P` 随即锁定，不可更改方法或参数；撤销、重置及重新挑战均保留这一段，玩家从 P 右侧继续证明。检查失败或通信失败时保留第六步，明确显示错误，可重新拖入 h 重试。每次进入重放引导，重置证明不会重放。其他区域遮罩并阻止操作；高亮位置随窗口、滚动和画布布局更新。


进入第二关时，先显示“证明与蕴含 · Proof & Implication”四页教程：第一页介绍 P、Q 及其与 Prop 的关系；第二页展示引导说明并翻开 `hp : P`；第三页依次翻开 `P → Q`、`h : P → Q`。翻开 h 后展示输入输出关系：两端标注 P、Q，中间标注 `h : P → Q`，第四页按 exact → apply 顺序翻卡，仅保留两种策略的简短介绍。全部翻开后进入原树形证明操作。

教程配置位于 `levels/level_02.json` 的 `introduction`，不是独立关卡节点。P、Q、P → Q 引用 Prop 配色，hp、h 引用统一证明色；翻卡不会提交证明、修改完成配置或提前请求 Lean 证明状态。每次重新进入第二关均从教程开始。

```lean
example (P Q : Prop) (h : P → Q) (hp : P) : Q := by
  exact h hp
```

方法册包含 `apply`、`exact`、`h`、`hp`。先选择 apply/exact 的一空位或两空位形态，再拖到目标右侧短线路上，将 h、hp 拖入空位。安装后的方法也可切换形态。

- 一空位生成 `exact t` / `apply t`。
- 两空位直接生成 `exact f x` / `apply f x`，不在代码中添加括号。
- 方法独立于目标方块，空位保留在方法块内。放入线路后自动延展、居中对齐。未完成部分保留末端短线；证明通过后不再有待接短线，已有连接保留。
- 目标浅黄、方法灰蓝、h/hp 浅紫、未填空位灰蓝，全部从统一配置解析。`tree.goalVisualTypeKey` 是视觉引用，不参与 Lean 判断。
- 填满后自动交给真实 Lean；`apply h` 产生右侧目标 P，再安装 `exact hp` 可完成证明；`exact h hp`、`apply h hp` 也可完成。
- 子目标由 Lean 返回，前端不判断类型，也不制造目标。完整证明会不含 sorry 地再次提交 Lean，最终检查通过后才报告所有目标已解决。
- 修改已应用的上游方法会撤回其后续操作，并按剩余步骤重新检查。失败后可替换空位中的项。
- 第二关依赖第一关，配置中已将第一关标记完成。第二关检查通过仅反馈证明结果，不自动写入章节完成状态。

只有显式配置 `tree.engine: "lean"` 的树形题接入上述执行器。未配置执行器的树形模板仍返回 HTTP 501 `PROOF_ENGINE_NOT_CONFIGURED`。
## 第 2.1 关：代码与只读树

完成第二关后点击“进入第 2.1 关”，或返回关卡树进入临时解锁的 2.1。第二关通过时只在当前页面内存中保存受控步骤，刷新即清除；不写入完成配置或浏览器持久存储。

- 侧册之外的三栏初始比例为 **50% 证明树、30% 代码、20% Lean Info**。拖动两条分隔线调整相邻栏，也支持分隔线聚焦后的左右方向键。重新进入恢复初始比例。
- 左侧使用本次第二关的真实证明步骤，服务端重新验证后绘制同样的只读树；不提供拖拽、空位切换等修改入口，树宽于视窗时可横向滚动。
- 代码区初始为空，只填写 `by` 后的证明体，每行一条 `apply` 或 `exact`，一或两个参数，参数仅允许 `h`、`hp`，最多 32 条非空行、10000 字符。空行可保留；不接收括号、注释、声明、import、#eval、by 或其他指令。
- 完整输入先由封闭语法校验，再从白名单词元重建 Lean 指令；Lean 决定目标、错误与证明是否合法。完整证明还会不含 sorry 地再次提交 Lean 检查。
- 点击“提交检查”后更新 Lean Info，包括当前目标、上下文、错误行及真实诊断；输入修改后提示当前显示是上次验证状态。
- 方法册沿用第二关四个条目，点击可展开代码写法，展示内容来自方法的 `codeExamples`，不会自动插入代码或修改左侧树。

只有配置 `code.engine: "lean"` 且关联真实树形题 `referenceLevelId` 的代码关卡启用该路径。其他代码模板保持 501 未配置提示。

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
| `levels/level_01.json` | 两页翻卡教学的文字、卡片、顺序和类型关系 |
| `levels/level_02.json` | 第二关上下文、目标、方法/项白名单及代码示例 |
| `levels/level_02_1.json` | 第 2.1 关，关联第二关 |
| `levels/content/level_01.md` | 旧版纯 Markdown 正文，当前第一关不再读取 |
| `levels/introductions/level_01.md` | 关卡树左侧介绍 |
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
| `POST /api/levels/{id}/code/reference` | 用 `steps` 重新验证本次第二关引用树并返回只读状态 |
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
node tests/browser-proof-introduction.cjs /path/to/existing/playwright/project
node tests/browser-navigation.cjs /path/to/existing/playwright/project
node tests/browser-tree-proof.cjs /path/to/existing/playwright/project
node tests/browser-code-workspace.cjs /path/to/existing/playwright/project
node tests/browser-chapter-carousel.cjs /path/to/existing/playwright/project
```

测试目录内的占位题目只验证框架，不纳入游戏。浏览器只注入框架配置和失败响应，不伪造 Lean 证明成功。后端测试确认用户自由源码不会进入 Lean 或子进程。第二关仅接收白名单方法/项 ID，由服务端生成 apply/exact 指令；客户端不能传入战术源码、上下文或 REPL 状态编号。每次请求独立重放受控历史，最多 32 步，交互会话设有超时与进程回收。

第二关浏览器测试使用真实 Lean，覆盖默认方法册、册间切换、形态切换、自动验证、两条证明路径、错误组合和修改后重放；已检查证明步骤截图。

第 2.1 关浏览器验证覆盖本次引用树、只读性、初始比例、指针与键盘调整分隔线、方法示例、真实代码证明、错误反馈、临时解锁和刷新清除；已检查初始与调整后截图。

章节滑动浏览器验证覆盖居中放大、自动吸附、首尾弹性阻力、拖动不误点击、键盘、窄屏对齐、触摸手势及减少动态效果偏好。

树形证明界面不再提供“提示”按钮或分级提示面板，关卡配置不再使用 `tree.hints`。蒙版教学引导及 Lean Info 保留。
