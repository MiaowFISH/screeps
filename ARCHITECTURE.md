# ARCHITECTURE.md

## 运行时模型

Screeps 引擎每 tick 调用一次 `loop`。代码以单文件 CommonJS 加载，没有文件系统和 `process`。跨 tick 状态只有三类：

- `Memory`：持久化 JSON，大小有限，适合放决策状态
- `RawMemory.segments`：大块临时数据，跨 shard 用 `InterShardMemory`
- 引擎全局堆：进程重启后丢失，适合缓存，不适合存唯一真相

当前 bot 使用 `Memory.creeps`（角色状态）、`Memory.version` + `Memory.config`（结构版本与房间开关）、`Memory.rooms`（每房 `spawnWaitSince`：spawn 开始攒目标身体成本的 tick；不再处理的房间会清掉该字段，空条目删除）、`Memory.stats`（每 tick 覆盖的 CPU / 经济快照）。除 `src/room/roomState.ts` 的 `blockingStructureCache`（按 room + tick 缓存 `findBlockingStructures` 结果）外，只有 `src/room/build.ts` 的 `planSignatures` 跨 tick：上一次规划没有产出（没新建、没清理工地）时记录输入签名（阻挡结构 type@x,y、己方结构与工地 id、spawn id、各 RCL 目标数），签名不变就跳过地形快照、PathFinder 与候选扫描；其余房间数据每 tick 重新采集。

引擎差异：官方 MMO 的 `Game.creeps` 不包含正在孵化的 creep；私有服 4.3.3 会把这些 creep 放进 `Game.creeps`（`spawning: true`）。因此 `Memory.creeps` 清理必须先收集所有 `spawn.spawning.name` 并跳过这些名字。若只按 `Game.creeps` 清理，官方引擎会在 `spawnCreep` 后第一 tick 删掉待孵化 creep 的 Memory，孵化完成后该 creep 没有 role，直接变成废人；私有服因引擎行为相反，测不出这个问题。

## 当前数据流

```mermaid
flowchart TD
  L[loop] --> M[Memory 迁移 + 清理死亡 creep（保留孵化中）]
  M --> G[按房间分组 Game.creeps]
  G --> C[每房一次状态快照: sources / my structures / hostiles / sites]
  C --> T[每房 tower: 攻击最近敌人 / 修最低 hits 比例]
  C --> P[每房自动建造: 最多 1 个 site]
  C --> S[每房空闲 spawn 产兵]
  S --> R[按 role 分发 creep.run]
  R --> H[harvester]
  R --> B[builder]
  R --> U[upgrader]
  R --> ST[loop 末尾覆盖写 Memory.stats]
```

房间层只维护 tick 内快照，没有跨 tick 状态机；任务层、情报层和 CPU 降级尚未引入。

source 分配：harvester 只在产兵时用 `PathFinder` 计算 spawn → source（goal 为 `{ pos, range: 1 }`，blocking structure 与地形墙设 255）成本与 8 邻域可采矿站位容量，然后分两阶段选择：先保证每个 `!incomplete && capacity > 0` 的 source 至少 1 人（取 cost 最小者），再在未满 source（`assigned < capacity`）中最小化 `cost * (assigned + 1)`；全满时回退 assigned 最少者，全部 incomplete 时回退全局 assigned 最少者且每房每次只 log 一次。选定后固定 `sourceId`；builder/upgrader 不固定 source，按 `crowd / capacity` 动态选最不拥挤且未满的 source（crowd = 绑定该 source 的 harvester 数 + 该 source 8 邻域内其余己方 creep 数，含孵化中 memory，同一 creep 不重复计），并列取距 creep 最近者，全满回退 crowd 最少者；需要能量时先从有存量的 extension withdraw，tower 不作取能目标，spawn 默认也不作取能目标。`RoomState.sources` 已按 `spawn.pos.getRangeTo(source)` 升序排序，无 spawn 时保持原序。

建造禁区：每个 source 与 controller 的 8 邻域，加上 spawn → source / controller 的 `PathFinder` 路径格；`roomCallback` 把地形墙、己方/中立/敌方 constructedWall 以及其他 blocking structure 设为 255，goal 为 `{ pos, range: 1 }`，`PathResult.incomplete` 的路径不参与铺路、也不进禁区。extension 候选避开禁区，2-3 格内不足时扩到 4 格；候选与 tower/storage 选址都要求至少一个可站立的相邻格（非墙、非占用），避免把工地放进围死的口袋。已存在且落在禁区内或四周无可站立邻格的 extension 工地每 tick 最多清理 1 个，tower/storage 工地不清理。

road 规划：只铺在 spawn → source / controller 的路径格上（排除起点/终点自身格），路径按 `PathFinder` cost 降序处理（先铺最长的路，例如 upper source），跳过已有 road、road 工地和占用格；road 优先级最低，必须等 extension/tower/storage 都已建成，每 tick 最多创建 1 个。source/controller 8 邻域内的路径格允许铺 road（不阻挡移动、能加速采集/升级），不建 wall/rampart。

## 模块职责

| 路径                    | 职责                                                                                            | 边界                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `src/main.ts`           | tick 编排：迁移、清理、状态收集、建造/产兵/role 分发、写 stats                                  | 不含采集/建造/产兵算法                                                                      |
| `src/memory.ts`         | Memory 版本号与幂等迁移                                                                         | 迁移只补结构，不重命名字段                                                                  |
| `src/room/roomState.ts` | 每房每 tick 一次 find 快照（含待孵化 creep memory）；分类 blocking structure 并提供每 tick 缓存 | 采集与分类，不做决策                                                                        |
| `src/room/spawn.ts`     | 人口目标、空闲 spawn 选择、source 分配、按容量攒目标身体                                       | 每房每 tick 最多产 1 个 creep；容量 ≤300 按 2H/1B/1U，301–550 按 3H/1B/1U，>550 按 3H/2B/2U；能量不足时最多等 100 tick，无 harvester 立即产兵 |
| `src/room/mining.ts`    | builder/upgrader 的 crowd/capacity source 选择                                                  | 只做纯选择与统计，不执行 role                                                               |
| `src/room/energy.ts`    | builder/upgrader 的取能目标判定（extension / spawn 策略）                                       | 纯选择，只认 extension；tower 与默认 spawn 排除                                             |
| `src/role/energy.ts`    | `withdrawEnergy` 取能与 `isWorking` 工作态判定                                                  | 只做单次 withdraw 与状态判定，不选 source                                                   |
| `src/room/tower.ts`     | tower 攻击与维修                                                                                | 敌人优先；能量低于 300 不维修；无目标评分、safemode                                          |
| `src/room/build.ts`     | RCL 目标建筑、选址与道路规划，每房每 tick 最多建 1 个工地                                       | 只规划 extension/tower/storage/road；目标数量按 RCL1-8 引擎上限；extension 避开采集站位、主路径与已有 road |
| `src/room/config.ts`    | 房间开关判定                                                                                    | 缺省启用                                                                                    |
| `src/stats.ts`          | 构造 `Memory.stats`                                                                             | 纯函数，输入全部由调用方提供                                                                |
| `src/role/harvester.ts` | 采集与回充                                                                                      | 负责 source 分配与能量投递                                                                  |
| `src/role/builder.ts`   | 建造，空闲时升级                                                                                | 有工地建造，无工地升级 controller                                                           |
| `src/role/upgrader.ts`  | 升级 controller                                                                                 | 只处理 controller                                                                           |
| `src/utils/body.ts`     | 按能量档位生成 body（300/400/550/800）与成本                                                    | 纯函数，可单测                                                                              |
| `src/types.ts`          | `Memory` / `CreepMemory` / `MemoryStats` 等运行时契约                                           | 新增 Memory 字段先改这里                                                                    |

## Memory 契约

```ts
interface Memory {
  version?: number;
  config?: {
    rooms?: Record<string, { enabled?: boolean }>;
  };
  rooms?: Record<string, { spawnWaitSince?: number }>;
  stats?: {
    time: number;
    cpu: { used: number; limit: number; bucket: number };
    creeps: number;
    rooms: Record<
      string,
      {
        rcl: number;
        energyAvailable: number;
        energyCapacityAvailable: number;
      }
    >;
  };
}

interface CreepMemory {
  role?: string;
  room?: string;
  building?: boolean;
  working?: boolean;
  upgrading?: boolean;
  targetConstructionSite?: string;
  sourceId?: string;
}
```

- 没有 `version` 的旧 Memory 视为 0，由 `src/memory.ts` 幂等迁移到 `CURRENT_MEMORY_VERSION`（当前为 1）。迁移只补结构，不重命名现有字段；后续版本在 `migrations` 表里追加。
- `Memory.config.rooms[roomName].enabled` 缺省视为启用；显式 `false` 会跳过该房间的 spawn、tower 与 role，已存在的 creep 原地闲置。
- `Memory.stats` 每 tick 覆盖写：`cpu.used` 在所有逻辑执行完后取，`creeps` 是清理后 `Memory.creeps` 的条目数（含正在孵化的 creep，因此可能与 `Game.creeps` 数量不同），`rooms` 只包含本轮处理的己方房间。
- 角色值是 `CreepRole` 枚举的字符串：`"Harvester"`、`"Builder"`、`"Upgrader"`，与旧 Memory 兼容。

## 私有服拓扑

```mermaid
flowchart LR
  Dev[本地仓库] -->|push.ts / HTTP| API[backend 21025]
  API --> DB[(db.json LokiJS)]
  API --> CLI[CLI 21026 localhost]
  CLI --> DB
  API --> Eng[engine + isolated-vm]
  Eng --> DB
  Backend[backend 进程] --> Logs[logs/*.log]
```

- Screeps `4.3.3`，LokiJS 单文件数据库 `db.json`，没有 Mongo/Redis
- mods：`node_modules/screepsmod-auth`、`node_modules/screepsmod-admin-utils`
- 游戏端口 `21025`，CLI 只监听 `localhost:21026`
- 代码上传到 `$activeWorld`，即 `users.code` 中 `activeWorld: true` 的记录
- 多账号（`MichaelBot`、`EmmaBot` 等）共用同一个世界，可用于对抗 scenario

## 演进方向

按依赖顺序，不要提前抽象：

1. **房间层**：已有每 tick 快照；下一步补跨 tick 缓存与多房扩展
2. **任务层**：角色只消费任务，不自己找目标；任务有优先级和租约
3. **情报层**：邻房扫描、敌情、活跃度，写入 segment 或 Memory
4. **防御层**：tower 目标评分、rampart 分层、safemode 条件、撤离
5. **扩张层**：remote mining、reserve、claim、跨房物流
6. **对抗层**：编队、boost、nuke；只在有明确收益时使用

## 已知风险

- tower 只打最近敌人，没有目标评分与 safemode；维修只有 300 能量下限
- 没有任务层，角色各自找目标；没有跨 tick 任务租约
- 只有 CPU 观测（`Memory.stats`），没有降级：bucket 低时仍执行全部逻辑
- 只处理 `room.controller?.my` 的己方房间；离开己方房间的 creep 不执行 role
- 房间开关会同时停掉 spawn、tower 与 role，相关 creep 原地闲置
- 迁移只有 v1 骨架；新增结构变更需要在 `migrations` 里追加版本
- loop 顶层记录堆栈后重新抛出；某个 tick 抛错会跳过该 tick 剩余逻辑，引擎判定失败
- 除 `blockingStructureCache`（按 room + tick）与 `planSignatures`（建造规划的输入签名）外，房间数据每 tick 重新 find，没有跨 tick 缓存；多房规模上去需要重新评估 CPU
- 引擎差异（孵化中 creep 是否出现在 `Game.creeps`）只能靠 `spawn.spawning.name` 兜底；清理顺序或白名单出错会静默废掉新 creep，私有服无法复现
- 私有服没有市场、power、shard、portal、nuke，tower 与对抗路径无法在私有服覆盖
