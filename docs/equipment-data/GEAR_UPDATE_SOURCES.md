# 装备资料更新：官方来源接入和审核

滑友提交、管理员录入/导入和官网采集统一进入待审，不直接写入公开装备库或选板助手。公开指导资料与选板规格是不同的数据；只允许明确绑定，不按中文名、型号或尺寸猜关联。

官方采集默认关闭且不内置生产来源。已找到可人工核对的官方产品资料，如 [Independent 桥型与尺寸表](https://independenttrucks.com/trucks) 和 [Powell Peralta Rat Bones 产品规格页](https://powell-peralta.com/powell-peralta-rat-bones-60mm-97a-wheels-4pack)。这些网页只作为候选证据，不等于稳定的机器接口、可用授权或人民币价格源。接入前确认来源提供方允许定时读取、验证实际响应和尺寸单位，再交给发布人配置。不要把线上配置、令牌或采集清单放进仓库。

## 运行配置

在部署方的应用配置里配置具体来源；只有运维能设置 URL。内置策略不接受任意用户链接作为采集 URL，不跟随重定向，不访问私网地址。仍应由运行环境对出站连接设置公网与目标域限制，特别是云主机的内部服务和元数据地址。

```yaml
app:
  gear-official:
    enabled: true
    cron: "0 10 4 * * *" # 北京时间；按来源约定设置频率
    feeds:
      - key: brand-catalog
        allowed-host: catalog.example.com
        url: https://catalog.example.com/approved-skate-feed.json
        format: CATALOG_JSON
```

- `CATALOG_JSON`：约定数据格式是 `{"items":[{"id":"brand-variant-id","kind":"NEW_MODEL","title":"品牌和型号","details":"可人工核对的规格与计量单位","sourceUrl":"https://catalog.example.com/items/brand-variant-id","observedDate":"2026-12-17"}]}`。同一源的一项变化会形成新候选；原始报价只作审核线索。
- `PRODUCT_JSON_LD`：只配置具体产品页，必须恰好有一个带 SKU、productID 或 MPN 的 `Product`，没有明确身份和规格不猜测其他型号，不读取页面标价。网页更改导致无法核对时，该来源任务报错、现有资料原样保留。重复核对同一型号同一事实不产生第二个候选。
- 上限 8 个来源、单次 100 条结构化记录、单份 512 KiB。管理员能读取启用状态和最近一次运行的摘要，应用重启后摘要重新计算；审核队列记录独立持久化。来源空白或报错不是更新，也不会下架旧装备。
- 审核时不得把缺失价格当作零，未明确规格、包装数量、货币、报价类型、核对日期和有效期的价格不能转成正式推荐报价。不存在同款确证时，不在现有资料上覆盖。实际是否发布由管理员决定。
