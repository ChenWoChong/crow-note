# 通过 Cloudflare Worker 同步 Crow Note

**Mac 本机库可连接，默认关闭。** 浏览器预览保持离线。手机端尚未正式启动，暂停适配、开发和测试。本文说明自建 Worker。需要直接连接 Cloudflare R2 或其他存储时，请看[多云配置与切换](../docs/CLOUD_SYNC.md)。

一个 Worker 对应一个笔记库。同一人的多台设备共用服务地址与访问令牌，持有令牌的人可以读写整个库。请只连接自己信任的服务。数据通过 HTTPS 传输，服务端可读取正文和附件，没有端到端加密。

## 在两台设备上试用

先备份两个本地目录，包含隐藏的 `.crow-note/`。首次测试请用独立目录和空服务。

1. 第一台 Mac 先选一个用于试用的笔记库，在「设置 → 云同步」选择「Cloudflare Worker · Crow Note」，填写服务地址与令牌，点「连接并同步」。
2. 另一台 Mac 选一个空目录，选择同一服务，填入相同的地址与令牌。首次连接会合并两边的文件，有内容的目录也会上传。不同用途的库请使用不同的 Worker。
3. 在第一台 Mac 保存一篇笔记，等待另一台自动接收，或点「立即同步」。修改一次正文后，打开「版本历史 → 恢复副本」验证原文仍在。

断开连接会移除本机钥匙串中的令牌，保留本地文件、同步进度和云端内容。若提示云端进度回退，先核对服务地址并备份本地目录。重新连接已清空的服务会从本机重新上传。

## 同步范围与恢复

- 同步当前库中已保存的 Markdown、标签顺序、回收站状态及受管文件。卡片和列表共用正文。客户端从指向 `.crow-note/assets/` 的 Markdown 插图、文件链接和旧版 `images` 生成附件清单，Worker 按内容保存，正文顺序不变。草稿、界面偏好、未引用文件及其他目录中的图片不上传。普通相对链接原样保留。[客户端兼容边界](../docs/MARKDOWN_EDITOR.md#旧图与文件)
- 网络中断时先保存在本机。自动模式合并约 200 毫秒内的写入，Worker 提交后唤醒已连接的客户端。旧服务每 30 秒检查一次。每 5 分钟重新核对本地文件。应用退出后暂停。仅手动模式请点「立即同步」。
- 不同段落或不同文件头字段的修改可以自动合并。冲突时保留两篇独立笔记，文件名标明「冲突副本」。历史恢复也会创建独立副本。
- 每篇最多保留 20 个版本（含当前）。在已连接的库中确认永久删除后，同步成功时云端会移除正文和历史，留下删除标记。其他设备接到删除时把原文件移至 `.crow-note/removed/`，并将未同步的修改另存为副本。断开连接后删除，或直接在文件管理器移走文件，都不会向云端发出删除请求。重要资料请另做备份。
- 单篇同步数据（含相对路径、Markdown 原文、附件清单）最多 1 MiB，每个附件最多 16 MiB。重复 ID、不可读文件或附件不一致会中止本轮同步。修复提示中的文件后点「立即同步」。

## Cloudflare 用到了什么

| 服务 | 在本项目中的用途 |
| --- | --- |
| Workers 和 `workers.dev` | 提供 HTTPS 地址，验证请求并转发给当前笔记库 |
| Durable Objects 及其内置 SQLite | 每个库有一个独立实例。用事务检查版本并提交笔记。图片和文件按内容去重，分成 512 KiB 的块与笔记历史一起存储 |
| Workers Secrets | 提供服务端的 `SYNC_TOKEN`，用于校验客户端令牌 |

[部署配置](wrangler.jsonc) 只绑定一个 `VAULT` 对象，无需另外创建 D1 数据库、R2 存储桶或 KV。Wrangler 是部署和调试工具。

## 已保存版本的变更通知

支持通知的客户端通过 `GET /v1/wait?after=N` 等待下一次提交。令牌和库标识校验通过后，已落后的客户端立即收到提示，其余请求最长等 20 秒。同一库最多同时等待 64 个请求。写入成功或永久删除后唤醒所有等待者，失败的写入和单独上传附件不触发。提示只含库标识与最新序号，客户端继续用 `/v1/changes` 补拉。自建旧服务不提供此接口时可返回 404。

等待提交和等待直连通知均支持可选的 `Crow-Listener` 请求头。应用只在当前进程和当前主题内复用随机生成的监听标识。客户端重连时，即使代理没有及时关闭旧请求，也可替换自己的等待，不影响其他设备。未带标识的请求仍独立等待至提交、断开或超时。

更新时沿用原 Worker 名称、绑定、令牌和 SQLite 存储。部署时包含 [wrangler.jsonc](wrangler.jsonc) 中的 [请求断开信号配置](https://developers.cloudflare.com/workers/runtime-apis/request/)。长轮询会产生请求，等待定时器也会影响 [Durable Object 休眠](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)。请按前台在线时长评估用量。

## 自行部署

从仓库根目录进入 `cloudflare/`，使用 Wrangler 4。选择独立的 Worker 名称，按提示在终端输入随机令牌。令牌应保存在本机私有文件或密码管理器中，避免放进命令、仓库或日志。

```sh
cd cloudflare
npx wrangler@4 login
npx wrangler@4 deploy --name my-crow-note
npx wrangler@4 secret put SYNC_TOKEN --name my-crow-note
```

命令中的 `my-crow-note` 替换为同一个独立名称。首次部署按提示注册 workers.dev 子域。连接时填写部署输出的 HTTPS 根地址，不附加 `/v1`。未配置令牌时服务拒绝访问。更新代码时保持 Worker 名称和 Durable Object 类名不变。重新执行 `secret put` 可替换令牌，各设备可点「更新凭据」填写新令牌。

## 为直连存储部署通知服务

可单独部署同一份 Worker，使用独立的 `SIGNAL_TOKEN`。只需要为直连存储传递通知时，保留 `VAULT` 绑定，省略 `SYNC_TOKEN`，笔记读写接口会保持关闭。也可在已有的笔记 Worker 上增加不同的 `SIGNAL_TOKEN`，两种用途使用不同的令牌、路由与 Durable Object 实例。

```sh
cd cloudflare
npx wrangler@4 deploy --name my-crow-signals
npx wrangler@4 secret put SIGNAL_TOKEN --name my-crow-signals
```

将示例名称换成自己的服务名。按提示输入单独生成的随机令牌。在两台设备的直连存储下打开「实时通知」，填写同一个 HTTPS 根地址与通知令牌，无需附加 `/v1/signals`。不需要将任何对象存储密钥交给 Worker。若两个令牌相同，通知接口拒绝启用。

通知服务只在内存中保存最近 128 个提交标记的指纹，重启后可以丢弃。每个请求最长等待 5 秒，一次唤醒所有正在等同一标记的设备。接收端使用本机凭据向原存储核对提交。支持[同样协议](../ARCHITECTURE.md#24-云同步协议)的自建服务也可提供通知。即使不部署通知，直连同步仍可用。

## 更换云厂商

Worker 选项也接受实现了[同一套 HTTPS 接口](../ARCHITECTURE.md#24-云同步协议)的自建服务。要改用直连对象存储或 WebDAV，请通过「添加连接」选择[对应类型](../docs/CLOUD_SYNC.md)。Worker 与 R2 即使在同一账号下也有独立的存储和历史。

先让所有设备完成同步，核对冲突副本，备份各自的笔记库（含隐藏目录 `.crow-note/`）。暂停编辑，先同步一台资料齐全的设备，再依次切换其余设备。

- **只保留当前内容**。选一台资料齐全的 Mac 连接新空库，上传当前笔记、标签和应用导入的附件。核对后，其他设备用空目录连接新库，避免旧文件重新上传。旧服务的历史版本和删除标记不会随文件迁移，草稿仍在原设备原库中。
- **保留历史并延续进度**。需要另写导出、导入工具。保留库标识、版本序号、文档原始字节、删除标记、附件分块和引用关系。新服务继续递增序号。切换前核对记录数和内容指纹，抽查附件、历史恢复及离线设备重连。仓库目前没有一键迁移工具。

## 本地验证

下列联测耗时较长，仅在用户明确要求时运行。按[当前工作范围](../AGENTS.md#当前工作范围)排除手机用例。

在仓库根目录另开一个终端，运行下面整段命令。需要 Node.js、Rust、curl 和 OpenSSL。确保 18887、18888 两个端口空闲。每轮使用一次性令牌和临时存储。测试会写入模拟笔记及删除标记，请勿指向在用的笔记库。

```sh
(
  set -e
  umask 077
  wrangler=$(npx --yes --package=wrangler@4 -c 'command -v wrangler')
  work=$(mktemp -d)
  SYNC_TOKEN=$(openssl rand -hex 32)
  SIGNAL_TOKEN=$(openssl rand -hex 32)
  export SYNC_TOKEN SIGNAL_TOKEN
  printf 'SYNC_TOKEN=%s\nSIGNAL_TOKEN=%s\n' "$SYNC_TOKEN" "$SIGNAL_TOKEN" > "$work/.env"
  export CROW_TEST_URL=http://127.0.0.1:18887
  "$wrangler" dev --config cloudflare/wrangler.jsonc --local \
    --port 18887 --inspector-port 18888 --env-file "$work/.env" --persist-to "$work/state" &
  worker=$!
  trap 'kill "$worker" 2>/dev/null || true; rm -rf "$work"' EXIT
  until curl --silent --max-time 2 --output /dev/null "$CROW_TEST_URL/v1/changes"; do
    kill -0 "$worker" || exit 1
    sleep 1
  done
  node --test cloudflare/worker.test.mjs
  cargo test --manifest-path src-tauri/Cargo.toml two_devices -- --ignored
)
```

接口测试覆盖身份验证、附件分块与内容指纹、同版本并发提交、历史和删除，并用约 25 秒验证多端唤醒、迟到订阅、断开、令牌隔离和空闲超时。Rust 测试用两个独立目录与两份 SQLite 记录模拟两台设备。要验证公网，请为测试单独部署一个空 Worker，并为上述两个测试命令设置该服务的 `CROW_TEST_URL`、`SYNC_TOKEN` 和 `SIGNAL_TOKEN`。
