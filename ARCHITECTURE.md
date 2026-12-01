# ARCHITECTURE.md

## 运行时模型

Screeps 引擎每 tick 调用一次 `loop`。代码以单文件 CommonJS 加载，没有文件系统和 `process`。跨 tick 状态只有三类：

- `Memory`：持久化 JSON，大小有限，适合放决策状态
- `RawMemory.segments`：大块临时数据，跨 shard 用 `InterShardMemory`
- 引擎全局堆：进程重启后丢失，适合缓存，不适合存唯一真相

当前 bot 只使用 `Memory.creeps` 和少量角色字段，没有版本号、迁移和全局缓存。

## 当前数据流

```mermaid
flowchart TD
  L[loop] --> C[清理死亡 creep 的 Memory]
  C --> T[单 tower: 攻击最近敌人 / 修最近受损结构]
  T --> S[spawn 配额决策]
  S --> R[按 role 分发 creep.run]
  R --> H[harvester]
  R --> B[builder]
  R --> U[upgrader]
```

问题：`loop` 里混了编排、塔逻辑、spawn 逻辑和硬编码对象；没有房间层和任务层。规模一上来，CPU 和可维护性都会先崩。

## 模块职责

| 路径                    | 职责                              | 边界                       |
| ----------------------- | --------------------------------- | -------------------------- |
| `src/main.ts`           | tick 编排、清理、spawn、role 分发 | 不应包含具体采集/建造算法  |
| `src/role/harvester.ts` | 采集与回充                        | 负责 source 分配与能量投递 |
| `src/role/builder.ts`   | 建造，空闲时升级                  | 只处理 construction site   |
| `src/role/upgrader.ts`  | 升级 controller                   | 只处理 controller          |
| `src/utils/body.ts`     | 根据可用能量生成 body             | 纯函数，可单测             |
| `src/types.ts`          | `CreepMemory` 等契约              | 新增 Memory 字段先改这里   |

## Memory 契约

```ts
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

当前没有 `Memory.version`。一旦结构变化，必须先加版本号和一次性迁移，否则旧字段会在新代码里变成隐式 `undefined`。

角色值是 `CreepRole` 枚举的字符串：`"Harvester"`、`"Builder"`、`"Upgrader"`。`src/role/harvester.ts` 里另有一处小写 `"harvester"` 比较，是不一致的已知 bug。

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

1. **房间层**：每房一个状态机，维护 source、spawn、tower、construction site 的缓存
2. **任务层**：角色只消费任务，不自己找目标；任务有优先级和租约
3. **情报层**：邻房扫描、敌情、活跃度，写入 segment 或 Memory
4. **防御层**：tower 目标评分、rampart 分层、safemode 条件、撤离
5. **扩张层**：remote mining、reserve、claim、跨房物流
6. **对抗层**：编队、boost、nuke；只在有明确收益时使用

## 已知风险

- `src/main.ts` 硬编码 tower ID 与 `Spawn1`，换房/换服即失效
- `Game.creeps[spawning.name]` 在孵化期间可能为 `undefined`
- 每 tick `console.log` 和多次全量 `room.find`，规模上去 CPU 会超
- tower 只打最近敌人，没有优先级、维修预算、safemode
- 没有 `Memory.version`，结构变更没有迁移路径
- 没有 loop 级故障边界；一个异常会跳过该 tick 的所有后续逻辑
