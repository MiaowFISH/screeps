# DEVELOPMENT.md

## 环境

- 本地：Bun，Node 24 LTS
- 私有服：Node 24 LTS（`lts/krypton`），Screeps `4.3.3`
- 公开世界：由 `screeps.com` 托管

服务器 `.nvmrc` 必须是 `lts/krypton`。`lts/*` 会漂移到 Node 26，screeps 的 `isolated-vm` 原生模块不可用。

## 命令

```bash
bun install
bun run build
bun run test
bun run lint
bun run format:check
bun run push-pserver
bun run push-default
```

`bun run build` 先由 `yakumo-tsc` 做类型检查，再由 `yakumo-esbuild` 打包。产物是 `dist/main.cjs`。

## 私有服运维

SSH：

```bash
ssh root@100.98.76.83
cd /root/screeps-world-server
```

### Node 版本

```bash
export NVM_DIR=/root/.nvm
. "$NVM_DIR/nvm.sh"
nvm use   # .nvmrc -> lts/krypton
node -v   # v24.x
```

### 启动与重启

```bash
pkill -f "node_modules/.bin/screeps start"
setsid nohup node node_modules/.bin/screeps start > start.log 2>&1 < /dev/null &
```

日志：

```bash
tail -f logs/backend.log
tail -f logs/engine_main.log
```

### mods

`mods.json` 里必须写相对路径：

```json
{
  "mods": ["node_modules/screepsmod-auth", "node_modules/screepsmod-admin-utils"],
  "bots": {
    "simplebot": "node_modules/@screeps/simplebot/src"
  }
}
```

只写包名会被 `path.resolve` 解析成项目根下的错误路径。

### 持久 API token

```bash
node node_modules/.bin/screeps cli
```

CLI 内执行：

```js
auth.createAuthToken("MichaelBot", "omp-dev");
```

把返回的 token 写入本地 `screeps.json` 的 `pserver.token`。私有服原生 token 只有 60 秒，不要用于自动化。

### tick 速度

```js
system.setTickDuration(100); // 100ms，约 10 tick/s
system.setTickDuration(1000); // 恢复默认
```

`setTickRate` 已弃用。加速只改变下限，脚本实际耗时超过下限时会自动变慢。

### CPU 限制

把开发账号的 CPU 调到接近新号：

```js
storage.db.users.update({ username: "MichaelBot" }, { $set: { cpu: 20 } });
```

验证完再调回 100。CPU 限制只在私有服模拟，不能替代 MMO 的真实 GCL 规则。

### 依赖安装

npm 11 默认不执行 install scripts，容易造成“安装成功但原生模块缺失”：

```bash
npm install-scripts ls
npm install-scripts approve isolated-vm @screeps/driver screeps
npm rebuild isolated-vm
node -e "require('isolated-vm')"
```

先诊断再重试，不要反复 `npm install` 空转。

## 回归清单

每次改行为，至少走完：

1. `bun run test`
2. `bun run build`
3. `bun run push-pserver`
4. 等 20 到 60 tick，拉 Memory：

```bash
curl -H "X-Token: <token>" http://100.98.76.83:21025/api/user/memory
```

5. 检查：spawn 是否继续出 creep、energy 是否归零、角色数量是否合理、loop 是否抛错
6. 检查 CPU：私有服把用户 CPU 设成 20 模拟新号，看是否超限

跨 tick/战斗/扩张行为，先在私有服构造 scenario，再推 MMO。

## 发布与回滚

```text
build → test → push pserver → 观察 → push default（灰度） → 全量
```

- 每次发布保留对应的 `dist/main.cjs` 和 git commit
- 回滚 = 重新上传上一份产物，不依赖平台的历史版本
- MMO 新逻辑用 `Memory.config` 按房间开关，先接管 1 个房
- 不要在同一天同时改经济和防御；出问题无法归因

## 经验教训

### 1. npm 11 的 allowScripts

`npm install` 显示成功，但 `isolated-vm` 没有编译，screeps 重启时才暴露。以后安装依赖先看 `npm install-scripts ls`，不要只看进程和 CPU。

### 2. nvm 别名会漂移

`lts/*` 指向当前最新 LTS（Node 26），不是项目需要的 Node 24。`.nvmrc` 写死 `lts/krypton`。

### 3. 私有服 token 不是长期凭证

原生 `authlib.genToken` 生成的是 60 秒会话 token。自动化必须用 `screepsmod-auth` 的持久 token，否则每次重启/闲置都要重新生成。

### 4. mods.json 用路径

Screeps 的 mod loader 对每一项做 `path.resolve`，包名不会去 `node_modules` 里找。

### 5. `$activeWorld` 的语义

API 中 `$` 前缀的分支名映射到 `activeWorld: true` 的代码记录。`push-pserver` 的 `branch: "$activeWorld"` 就是覆盖当前激活代码。

### 6. tick API

`system.setTickDuration(ms)` 是当前可用接口，`setTickRate` 已弃用。实测 100ms 对应约 10 tick/s。

### 7. 私有服与 MMO 的差异

私有服没有市场、power、shard、portal、nuke 和真实入侵者；CPU 可以随意改。涉及这些的功能必须在 MMO 或 PTR 验证，不能拿私有服结果当生产结论。

### 8. 先诊断再重试

本次多个 `npm install` 并行、重复编译，原因是没先看 install scripts 状态。后续排查顺序：版本 → 安装脚本 → 原生模块 → 服务日志 → 代码。
