# Screeps Bot

持久世界用的 Screeps TypeScript bot，构建链使用 yakumo + esbuild。

## 环境

- Bun 1.4+
- Screeps 账号 Token

## 初始化

```bash
bun install
cp screeps.sample.json screeps.json
```

编辑 `screeps.json` 填入 Token。`screeps.json` 已被 git 忽略。

## 构建

```bash
bun run build
```

产物为 `dist/main.cjs`，CommonJS 格式，包含 `loop` 导出。

## 上传

```bash
bun run push-default
bun run push-pserver
```

上传脚本读取 `screeps.json` 中对应目的地的配置，将 `dist/main.cjs` 推送到指定分支。

## 检查

```bash
bun run lint
bun run format:check
```

## 测试

```bash
bun run test
bun run test:watch
bun run typecheck:test
```

测试使用 Vitest，`test/setup.ts` 定义测试需要的 Screeps body part 常量。

## 说明

- 安装依赖使用 Bun，`bun.lock` 是实际锁文件。
- Screeps 运行时自带 lodash 3.10.1，源码直接使用全局 `_`；`lodash` 与 `@types/lodash` 作为开发依赖安装，不进入 bundle。
- `bunfig.toml` 将 `@oxlint` scope 指向 npmjs，因为 npmmirror 缺少对应平台的 native binding。
- yakumo 4 只接受 npm、pnpm、yarn 作为 `packageManager`，因此 `package.json` 保留了 `yarn@4.12.0` 供 yakumo 做 workspace 检测。
- `yakumo build` 先由 `yakumo-tsc` 做类型检查并输出声明文件，再由 `yakumo-esbuild` 打包。
- `esbuild` 由 `dumble` 驱动，入口和输出由 `package.json#main` 与 `tsconfig` 的 `rootDir`、`outDir` 决定。

## 文档

- [AGENTS.md](AGENTS.md)：进入项目先读的约定、命令与环境陷阱
- [ARCHITECTURE.md](ARCHITECTURE.md)：运行时模型、数据流、模块边界、私有服拓扑
- [DEVELOPMENT.md](DEVELOPMENT.md)：开发命令、私有服运维、回归与发布清单
- [TODO.md](TODO.md)：当前进度与下一步
- [USER-GUIDE.md](USER-GUIDE.md)：面向使用者的部署与排障说明
- [docs/official](docs/official)：Screeps 官方文档源码，本地 API 与机制参考
