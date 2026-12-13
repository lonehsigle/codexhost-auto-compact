# v1.1.0 接口与验证报告 / Interfaces and verification

## 安装回归 / Installation regression

v1.0.0 基线 `a32b2185496bff574bcbcaafa19d983e6c0710ac`，正式 ZIP 的 SHA-256 为 `a63c112c38b1325be57858fb43ebfe0fdef191f3865509ec8374939499977509`。旧测试将 `licenses/COPYING` 当作预期文件，旧验证器调用了解压、清单解析与声明资源检查，却漏掉安装准备时全量生成文件索引的步骤。CodexHost 0.45.0 的 `Rk` 允许 `LICENSE`、`.txt` 等，拒绝无扩展名的 `COPYING`。新版将仓库 `licenses/COPYING` 逐字节映射到 `licenses/COPYING.txt`。两份许可证的原文哈希均有测试覆盖。

The v1.0.0 checks accepted the source list and validated declared assets. The actual staging index also checks every path, extension, file size, aggregate size and digest. `licenses/COPYING` failed that step in both flows. The new archive changes only the GPL text's filename and preserves both complete license texts.

| macOS CodexHost 0.45.0 | 实测结果 / Observed result |
| --- | --- |
| 本地 ZIP 与模拟市场传输 / Local ZIP and offline catalog transport | 两条路径均拒绝原正式包 / Both reject v1.0.0 with `Unsupported extension package file: licenses/COPYING` |
| 1.1.0 | 两条路径均可安装并再次核验完整索引 / Both install, reopen, verify every indexed file and enable the extension |
| 页面与后台 / Page and backend | 读取 JS/CSS、运行后台进程、调用应用及撤销、停用后拒绝调用、卸载 / Load assets, run the backend, apply and undo through page events, deny disabled calls, uninstall |

`verify-host.mjs` 从本机可信应用包加载运行时，在执行命令分派前导出原有函数。没有修改宿主或校验逻辑。用内存响应模拟目录与 ZIP 传输，其余走宿主自己的目录解析、版本和 SHA 校验、ZIP 结构与 CRC 检查、全包索引、清单和资源解析、暂存与提交、重新读取、启用及后台入口检查。页面使用合成 DOM。所有操作使用隔离目录，禁网，不启动 GUI。

The verifier exposes bundled functions in memory before command dispatch. It uses the original validators and extension manager. Catalog and ZIP responses are in memory. The Host checks the catalog, expected ID/version, archive hash, ZIP structure and CRC, full index, manifest and resources, stages and commits files, verifies integrity again and launches the backend. A synthetic DOM drives the packaged page through real backend IPC. The isolated test blocks networking and leaves the application and user directories untouched.

## 权限与保存 / Permissions and persistence

`manifestVersion: 2`，`page.apiVersion: 1`，新增 `backend.apiVersion: 1`。页面调用 `api.backend.invoke`，后台通过 `activate(ctx)` 注册四个方法。不注册注入、挂件或账户服务，不调用网络、会话或子进程接口。Node 后台具有 Host 用户的系统权限，只应在受信环境使用。Host 的插件设置存储不能修改引擎文件，后台没有引擎目录参数，隔离验证也确认 `CODEX_HOME` 不透传。页面仅允许确认候选位置，选择自定义路径由本机用户通过独立工具完成。

Host 0.45.0 supplies extension settings and a shared Node backend. It does not supply a scoped engine configuration API, an engine directory argument or a backend directory picker. The backend runs with the Host user's privileges. No shell, conversation or network access is used. The local helper can record a user-selected directory. The macOS picker is run by the user outside the plugin. See [README](README.md).

| RPC | 允许参数 / Accepted inputs | 结果 / Result |
| --- | --- | --- |
| `locate` | 无 / none | 候选路径及标识 / candidate location and identity |
| `preview` | `target` | 两个旧值、撤销目标及版本指纹 / old pair, undo pair and revision |
| `apply` | `target`, `revision`, `limit` | 正整数 `int64`，范围固定为 `total` / positive decimal limit with fixed `total` scope |
| `undo` | `target`, `revision` | 目标值未发生冲突时只恢复两项 / restore the pair only when the applied values still match |

后台拒绝额外参数。页面不传路径、文件内容或命令。`toml.mjs` 对受支持语法做全文件解析、重复键检查和目标类型检查，仅按值的原始区间替换，缺失项插在文件开头，再次解析后才提交。支持单双引号键和字符串、十进制整数、常见浮点数、布尔值、数组、内联表、点分键和普通子表。多行字符串、数组表、日期时间、部分数字和复杂表组合会拒绝。语法检查不验证其他字段的引擎语义。

The conservative TOML subset parser validates the full file before and after editing. It tracks duplicate keys and exact text spans, supports quoted keys and strings, decimal numbers, booleans, arrays, inline tables, dotted keys and ordinary sections. Unsupported forms fail closed. This does not validate the engine semantics of unrelated settings. Only the two target values and safe status information cross the page boundary.

写入采用目录身份检查、文件所有者和权限检查、禁止跟随符号链接、拒绝多重硬链接、独占锁、版本指纹、同目录私有临时文件、同步、替换前重新核对及读回。只备份两个值，不复制其他配置。锁覆盖使用此工具的写入方，外部编辑器不遵守该锁时，最终检查与重命名之间仍可能竞争。中断可能留下锁或临时文件，配置与备份不是跨文件事务。请勿同时编辑，发生异常先重新读取。

Writes check directory identity, owner and access modes, refuse links, use exclusive creation, a cooperative lock, revision checks, private same-directory temporary files, sync, final rechecks and readback. Only the two values are backed up. An external writer ignoring the lock can still race the last check and rename. A crash may leave a lock or temporary file. Config and backup are separate file operations. Avoid concurrent edits and reread after errors.

## 复测 / Reproduce

使用 Node.js 24.2+、Info-ZIP 和可信构建。安装验证需要本机 CodexHost 0.45.0 及原版 ZIP，若本地没有 ZIP 则从上述 Git 基线隔离重建。引擎验证使用 ChatGPT 随附的 Codex CLI。两个集成脚本均通过 macOS `sandbox-exec` 禁网，接受可选的应用包或原生 CLI 路径。

Use Node.js 24.2+, Info-ZIP and trusted builds. The Host test uses the local original archive or rebuilds the pinned Git baseline. Both macOS integration tests run offline in disposable directories. Optional arguments select the CodexHost bundle or native Codex executable.

```sh
node --test test/plugin.test.mjs
node build.mjs
PLUGIN_ZIP=dist/context-check-1.1.0.zip node --test test/plugin.test.mjs
node verify-host.mjs
node verify-engine.mjs
shasum -a 256 dist/context-check-1.1.0.zip
```

原生 `codex-cli 0.177.3` 禁网测试通过 `config/read` 核对应用后的 `217600 / total`、撤销后两项为空、替换后的 `197000 / total` 以及恢复后的 `132000 / body_after_prefix`。同时覆盖默认目录、自定义目录、项目及启动参数覆盖。未测试实际 GUI、Linux、原生 Windows、联网远程 Host 或真实会话压缩时点。

Offline `codex-cli 0.177.3` returned `217600 / total`, two absent overrides after undo, `197000 / total` after replacement and `132000 / body_after_prefix` after restoration. Checks cover default and custom homes, trusted project overrides and session flags. Live GUI, Linux, native Windows, networked remote Hosts and real compaction timing were outside these tests.
