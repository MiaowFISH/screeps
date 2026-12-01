# TODO

更新时间：2026-12-01
当前阶段：0，迭代链路

## 进行中

- [ ] `scripts/e2e.ts`：构建 → 上传私有服 → 等 N tick → 拉 Memory → 断言关键状态
- [ ] 私有服 staging 环境：1 秒 tick、CPU 20、与 MMO 接近的 GCL，用于发布前验证

## 下一步

- [ ] 清理 `src/main.ts` 的硬编码：tower ID、`Spawn1`、`Game.creeps[spawning.name]`
- [ ] 修复 `src/role/harvester.ts` 中 `"harvester"` 与 `CreepRole.HARVESTER`（`"Harvester"`）大小写不一致
- [ ] 增加 CPU 预算：按模块记录 `Game.cpu.getUsed()`，bucket 低时降级
- [ ] 增加 `Memory.version` 与一次性迁移
- [ ] 私有服 e2e 覆盖：spawn 不卡死、energy 不归零、loop 不抛错
- [ ] 停止每 tick `console.log`，改成按需/采样

## 已完成

- [x] 私有服基础链路：`.nvmrc` 固定 `lts/krypton`，修复 npm 11 install scripts，`isolated-vm` 编译通过
- [x] 加载 `screepsmod-auth` 与 `screepsmod-admin-utils`
- [x] 创建持久 API token，写入本地 `screeps.json`
- [x] 私有服 tick 从 1/s 调到约 10/s（`system.setTickDuration(100)`）
- [x] `bun run push-pserver` 上传成功，Memory 显示新 role 在运行
- [x] 项目文档结构：AGENTS、ARCHITECTURE、DEVELOPMENT、TODO、USER-GUIDE
- [x] 本地 Vitest 5 项通过

## 暂缓 / 长期

长期目标先不展开，等迭代链路稳定后再定。方向顺序：经济稳定 → 防御与情报 → 扩张 → 小规模对抗。

## 续接说明

下次从“进行中”第一条开始。动手前先跑：

```bash
bun run test
bun run push-pserver
```

确认私有服链路仍然可用，再改逻辑。
