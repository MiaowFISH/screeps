# TODO

更新时间：2026-12-01
当前阶段：0，迭代链路

## 进行中

- [ ] 私有服 staging 环境：1 秒 tick、CPU 20、与 MMO 接近的 GCL，用于发布前验证

## 下一步

- [ ] CPU 降级：先积累 MMO / 私有服的 `Memory.stats` 实测数据，再决定 bucket 低时的降级策略
- [ ] 道路维修：RCL2 没有 tower 时只建不修；RCL3 有 tower 后把 road 纳入 tower 维修目标
- [ ] e2e 增加断言：房间 energy 不归零、loop 无异常、`Memory.stats` 字段完整
- [ ] 多房与跨 tick 房间缓存：当前每房每 tick 重新 find，规模上去需要评估 CPU

## 已完成

- [x] 房间层自举：`src/room/*` 处理任意己方房间，不再硬编码 spawn 名与 tower ID
- [x] 修复 `src/role/harvester.ts` 中 `"harvester"` 与 `CreepRole.HARVESTER`（`"Harvester"`）大小写不一致
- [x] 修复连续产兵时 harvester 分配到同一 source：角色计数与 source 占用计入本房正在孵化的 `Memory.creeps`
- [x] 修复 `Memory.creeps` 清理误删孵化中 creep：先收集所有 `spawn.spawning.name` 再清理，兼容 MMO 与私有服的 `Game.creeps` 差异
- [x] 自动建造：RCL2/3/4 的 extension/tower/storage 目标与选址，每房每 tick 最多 1 个工地，不规划 wall/rampart
- [x] 道路规划：在 spawn → source/controller 路径格铺 road，低优先级让位给容量与防御，每 tick 最多 1 个工地
- [x] builder/upgrader 按 `crowd / capacity` 动态选 source；harvester 保持固定 `sourceId`；road 按路径 cost 降序铺
- [x] `Memory.version` 与幂等迁移骨架（旧 Memory 视为 0，迁移到 1）；`Memory.config` 按房间开关
- [x] CPU 观测：每 tick 在 `Memory.stats` 记录 `cpu.used/limit/bucket`、creeps、逐房 rcl/energy
- [x] 停止每 tick `console.log`：只在 spawn 成功/异常与 loop 异常时输出
- [x] `scripts/e2e.ts`：构建 → 上传私有服 → 等 N tick → 拉 Memory → 断言关键状态
- [x] e2e 基础覆盖：spawn 不卡死、角色合法、creep 数不下降
- [x] 私有服基础链路：`.nvmrc` 固定 `lts/krypton`，修复 npm 11 install scripts，`isolated-vm` 编译通过
- [x] 加载 `screepsmod-auth` 与 `screepsmod-admin-utils`
- [x] 创建持久 API token，写入本地 `screeps.json`
- [x] 私有服 tick 从 1/s 调到约 10/s（`system.setTickDuration(100)`）
- [x] 私有服上传成功，Memory 显示角色在运行
- [x] 项目文档结构：AGENTS、ARCHITECTURE、DEVELOPMENT、TODO、USER-GUIDE
- [x] 本地 Vitest 覆盖 body、Memory 迁移、房间开关、spawn 选择、待孵化计数、tower 维修、stats、建造目标与选址、建造禁区与道路规划、crowd/capacity source 选择

## 暂缓 / 长期

长期目标先不展开，等迭代链路稳定后再定。方向顺序：经济稳定 → 防御与情报 → 扩张 → 小规模对抗。

## 续接说明

下次从“进行中”第一条开始。动手前先跑：

```bash
bun run test
bun run push-pserver
```

确认私有服链路仍然可用，再改逻辑。
