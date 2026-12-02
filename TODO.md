# TODO

更新时间：2026-12-02
当前阶段：0，迭代链路

当前状态：MMO `W22N19` RCL2；3 个 harvester（1 个绑 source A、2 个绑 B），source A 已实际采集；road 工地沿 x=32 推进，(32,39) 已开工，未新增 (28,40) 工地；CPU 约 1.4–2.4/20，bucket 10000。

## 进行中

（无。经济改造、取能策略与寻路修复已完成，MMO 灰度验证通过。）

## 下一步

- [ ] 私有服 staging profile：1 秒 tick、CPU 20、GCL1，用于发布前回归
- [ ] e2e 增加 spawn 能量采样断言：连续采样确认 spawn/房间能量不归零
- [ ] e2e `creeps-non-decreasing` 容忍死亡→补孵的短暂 14→13→14，避免误报
- [ ] 道路维修：RCL2 没有 tower 时只建不修；RCL3 有 tower 后把 road 纳入 tower 维修目标
- [ ] 多房与跨 tick 房间缓存：当前每房每 tick 重新 find，规模上去需要评估 CPU

## 已完成

- [x] CPU 热点分析（2026-12-02）：私有服 2 房 RCL5 / 14 creep 实测，分段计时显示建造规划约 45%（每 tick 6 次 PathFinder + 2 次 48×48 地形扫描）、role 约 47%、房间快照约 4%；给 `planConstruction` 加输入签名缓存，输入未变且上次无产出时跳过地形/寻路/选址，e2e 同场景 CPU 均值 9.84 → 6.26（-36%）
- [x] builder/upgrader 满仓进入工作态（2026-12-02）：统一 `isWorking`；满仓（或 withdraw）才进入，进入后用到 0，空 source 且有能量时直接工作，修复 2 能量就建造/升级
- [x] CPU 输入签名缓存（2026-12-02）：`planSignature` 含 blocking `type@x,y`、己方结构/工地 id、spawn id、RCL 目标数量；同数量换位置会重算
- [x] 经济改造（2026-12-02）：550 档 harvester 与 upgrader 改为 `3W/2C/3M`；builder/upgrader 选 source 时计入已绑定该 source 的 harvester，不再抢占固定采矿位
- [x] builder/upgrader 取能（2026-12-02）：保留 300 产兵能量，只从 extension 取能（至少 50 且覆盖本次计划支取量），tower 不取，spawn 默认不取
- [x] 寻路修复（2026-12-02）：对 source/controller/结构/工地的 `moveTo` 显式 `range: 1`；PathFinder goal 使用 `range: 1`；`incomplete` 路径不铺路、不进建造禁区；blocking structure 纳入 255 代价并从 source 容量中排除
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

下次从“下一步”第一条开始。动手前先跑：

```bash
bun run test
bun run push-pserver
```

确认私有服链路仍然可用，再改逻辑。
