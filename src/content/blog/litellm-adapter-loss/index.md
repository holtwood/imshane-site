---
# synced-from: blog-export-v1
title: "逐字段比对只剩 2.8%：我为什么拆掉 LiteLLM"
description: "同一请求双链路回放：字段一致率直连 99.9%，经 LiteLLM 只剩 2.8%。"
date: '2026-10-12'
cover: "./cover.png"
tags:
  - "自托管"
  - "AI 基础设施"
  - "LiteLLM"
  - "Claude Code"
categories: []
---

2026 年 10 月 11 日，我把 LiteLLM 从 Claude Code → LiteLLM → AxonHub → 上游中转这条链路里拆掉了。

这些请求全都返回 HTTP 200。问题不在状态码，而在请求内容有没有原样送到上游。

我拿同一份请求分别走了两条链路，对最终发往上游的正文按同一口径逐字段比对：Claude Code 直连 AxonHub 时字段一致率是 **99.9%**；多走一层 LiteLLM，只剩 **2.8%**。

LiteLLM 负责 Anthropic/OpenAI 协议转换和统一模型网关，我自托管的 AxonHub 负责渠道路由和多账号调度。下面按我排查的顺序写：先看到反常，再排除误判，最后拆到源码里的根因。

## 一、这层网关本来是干什么的

Claude Code 用 Anthropic 的 `/v1/messages` 协议，我的上游中转用 OpenAI 兼容协议，中间需要有人翻译。LiteLLM 正好补上这一层，还顺手提供统一模型表、虚拟 key 记账和 WebSearch 拦截。

拆掉之后回头看，翻译本身并非非它不可：直连时，AxonHub 同样能接住 Claude Code 的 Anthropic 入口并路由到同一上游。我需要判断的是，它附带的那些功能是否值得换来转换损耗。

转换层有个麻烦：**它可以在不报错的情况下改变请求内容**。HTTP 200 只说明传输成功，不说明模型收到的还是客户端原本要发的东西。


> 中间转换层最危险的地方是沉默：报错还能看见，字送到了、意思变了却没人报警。这类组件上线前，先用同一份请求做一次逐字段回放比对，比读十页文档都直接。

## 二、第一个反常：请求没报错，内容却被换了

我先做了个对照实验。把同一份 Claude Code 出站请求分别回放进两条链路：

- Claude Code → AxonHub；
- Claude Code → LiteLLM → AxonHub。

返回结果不看，只看最终发往上游的请求正文，按同一套规范化字段口径比对：


| 链路 | 字段一致率 | 结果 |
| --- | --- | --- |
| 直连 AxonHub | **99.9%** | 字段基本原样送达 |
| 经过 LiteLLM | **2.8%** | 多数字段被重组、变形或丢失 |

这两个数是字段级一致率，不是语义保留率：不少字段只是换了写法，意思没变。它也不是上游官方指标，只适合同一口径下比较。不过 `metadata`、`cache_control`、`output_config` 和部分 content block 类型被重组、变形甚至直接删掉。这些改动会真实改变请求行为，差距已经足够说明问题。

客户端以为自己在和上游说话，其实中间有人把话重新组织了一遍，还没告诉它改了哪些。

## 三、第二个反常：缓存只有约 7%，但请求其实是纯追加

另一个独立的异常是 DeepSeek 前缀缓存命中率只有约 7%。

前缀缓存可以理解成：上游把算过的 prompt 前缀记下来，前文没变就不用重算。DeepSeek 的缓存按账号隔离，还有一条硬规矩：**改动任一已存在消息，整段前缀就失效**。

所以我先查了客户端：会不会 Claude Code 每轮都改写了历史消息？

我临时打开出站正文存储，把一个长会话里每轮实际发出的正文逐条做规范化哈希比对。结果：**前 1263 条消息逐字节相同，整体 99.87% 是纯追加**。

客户端没有改坏历史消息，问题不在内容漂移。内容基本没变，缓存却打不上，原因还得往下找。

## 四、致命细节：64 字符切断了 session_id

答案在路由层。

我的上游中转有多账号 key 池，缓存按账号隔离，同一会话要稳定落在同一把 key 上才能命中。AxonHub 的粘性策略也很直接：有会话级 trace 就走一致哈希，没有就随机选 key。

会话标识放在 Claude Code 的 `metadata.user_id` 里。里面存着一段 JSON：`{"device_id":"…","account_uuid":"…","session_id":"…"}`。

我命中的是 Anthropic→Responses 路径。LiteLLM 把它映射成 OpenAI 的 `user` 字段时，做了很小但很致命的一步：

```python
"user": str(user_id)[:64]
```

64 字符截断。`device_id` 排在 JSON 最前面，`session_id` 在后面；截断之后，真正用来区分会话的部分被整个切掉。同一台机器上，所有会话的前 64 个字符都长得一样。

因果链就此闭合：

1. AxonHub 拿不到能区分会话的 trace；
2. 路由层随机选 key；
3. 同一会话被撒进不同上游账号；
4. 缓存按账号隔离，命中率只剩约 7%。

下线 LiteLLM 改直连后，AxonHub 看到的是原始 `metadata.user_id`，能解析出 `session_id`，同一会话稳定落到同一把 key。实测缓存命中升到 **98–99.8%**。客户端和上游都没变，差别只在中间那层转换。

## 五、继续拆：损失不只是缓存

缓存最容易看到，但不是唯一损失。以下问题我都在 LiteLLM 源码里逐行核实过；当时部署的是 v1.101.0，这里只写这个版本还能看到的机制，已经修好的上游票据不计入这次损失。

### 1. effort 被物理性压平

Claude Code 对非内置模型走 `thinking.type: "enabled" + budget_tokens` 路径。用户选的 `output_config.effort` 也随请求发出。effort 可以粗略理解成「思考强度档位」：我在客户端选 `max`，上游按理该收到 `max`。

适配器的关键逻辑是：

```python
declared_effort = (
    output_config.get("effort")
    if thinking_type == "adaptive"
    else None
)
```

只有 `adaptive` 分支会读 `output_config.effort`。我命中的 `enabled` 分支不读它，而是按 token 预算分桶；分桶表封顶到 `high`，不可能产出 `max`。

旁路也基本堵死：`output_config` 不会原样透传；就算从顶层注入 `reasoning_effort: "max"`，未登记模型还会沿 `max→xhigh→high` 的降级链被压回 `high`。

所以客户端显示用户选了 `max`，上游实际收到的始终是 `high`。

### 2. `cache_control` 被静默剥除

这里的 `cache_control` 和前面 DeepSeek 的自动前缀缓存不是一回事，它是 Anthropic 协议里用来显式标记缓存断点的字段。

某些 Anthropic→Responses 转换路径只认 OpenAI 方言的断点字段，不认 `cache_control`。system prompt 还会被压平成顶层的 `instructions`，连「断点挂在哪个 block」的位置信息也一起消失。

丢掉标记反而无意中抹掉了一个漂移源：Claude Code 每轮会把标记滑到最后一个块，标记本身就会制造字节漂移。但这只是副作用，后来我用自己的 callback 主动做了归一化。**可控地剥除**和**静默地丢失**是两回事。

### 3. 还有两笔小账

- 未登记模型会被判成不支持原生流式：先改成非流式收完整响应，再由假流式迭代器切成小段重放。功能事件不一定丢，但首 token 要等完整响应回来。
- Claude Code 强制 `web_search` 时，首轮 `tool_choice` 会被改写成内部工具 `litellm_web_search`；后续没有清掉这个强制选择，模型被迫再次调用。客户端没声明过的 `tool_use` 泄回去以后无法返回 `tool_result`，下一轮不是卡死就是 400。

单看每一项都像「边界情况」，放在一起就是转换层在持续收税。

## 六、处置：先止血，再拆

第一步止血：先不动 LiteLLM，在 AxonHub 渠道层把出站前的 `high` 映射回 `max`。这是语义补偿，代价很明确：这些渠道上真正的 `high` 档不能用了。

第二步下线：`docker compose stop` LiteLLM，Claude Code 各 profile 改直连 AxonHub。请求内容、缓存粘性和会话记账一次性恢复正常。

前提是 LiteLLM 的收益已经可以替代：统一模型表交给路由层渠道前缀，WebSearch 拦截交给 MCP 搜索，虚拟 key 记账也不是非要这一层。如果「可有可无的统一」要拿 97.1 个百分点的字段一致率差距来换，这层不值得留在主链路。

## 七、我带走的四条经验

**1.「200 + 静默丢参」是网关类软件最恶劣的 bug 形态。** 报错你会看见，丢参你不会。丢一个调用方显式设置的参数时，要么返回 400 说出来，要么至少打条 warn。

**2. 转换层的税要按整条链路算。** 单看一个字段不明显；`metadata`、`cache_control`、`effort` 一起丢，字段一致率就只剩实验里的 2.8%。评估网关看逐字段的净保真，不看单点功能表。

**3. 取证要准备「终结手段」。** 这轮最有用的是三件事：出站正文存储加哈希比对，排除内容漂移；同一请求双链路回放，量化转换损耗；直接读适配器源码，确认文档没说清的分支。

**4. 原生协议端点优先直连。** 转换层必须有明确收益才值得存在。能省一点配置，不等于应该站在请求主路径上。

---

*2026-10-24 更新：LiteLLM 的 Exited 容器已于该日删除；`litellm:v1.101.0` 镜像与部署目录保留，回滚需 `docker compose up -d`。上游各 issue/PR 的修复状态见下一篇。*
