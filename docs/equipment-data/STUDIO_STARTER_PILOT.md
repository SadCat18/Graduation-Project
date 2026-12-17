# 滑板工作室：首批可核对资料

核对日期：2026-12-17。这个候选包只记录下列具体规格和链接，不代表实时库存、大陆可购覆盖、价格或图案使用授权。**更新代码不会自动导入或发布这份目录。** 网站没有站内购买。

## 复现与启用

1. **全新空库**：应用启动正常时默认只展示明确标注的结构示意，已发布配件数为零。拥有明确权限的管理员先按 [参考目录 v2 导入规程](reference-v2-runbook.md) 从 `normalized-equipment.reference.v2.json` 预检并初始化空的隔离目录（50 款、122 条规格记录，其中 120 条已启用、2 条历史保留；60 条报价是历史来源，不等于当前可买）。
2. **已有目录**：不要为了看新版重新导入全量 v2。先备份并查看当前目录版本。针对拟修改记录，拿当前版本和来源逐项比较；只在保留旧身份、已确认字段和版本历史的前提下，选择范围内的更高版本。线上是否用了 v2 或包含后续改动，本批未操作也未验证。
3. **小批候选**：运行 `python3 docs/equipment-data/build_studio_starter_pilot.py` 复现 `studio-starter-pilot-20261217.json`。候选是基于原 v2 的小补丁，不是独立母库。先调用已存在的管理员导入预检并核对错误、版本、来源、公示范围，再由有权人员确认；遇到版本冲突重新从当前目录制作候选，不绕过锁。
4. 候选仅更新 1 项旧产品资料、4 项旧轮子规格，新增 2 项桥款与各自的 144 规格，附 2 条海外购买渠道。没有新增国内已核实购买链接、国内估价、活动库存、商品图片、硬性适配规则或删除项。渠道核对截止日期是内部复核门槛，不是商家承诺。它们过期后不会作为当前直达链接，旧来源仍可作为历史资料查看。

### Spitfire

[Spitfire Formula Four Classic 厂家表](https://www.spitfirewheels.com/formulafour/) 的 Classic 行：52 mm 宽 32 mm / 滚动面 15.5 mm；54 mm 宽 33.5 mm / 滚动面 16.5 mm。仅更正 v2 已有的 52/54×99A/101A 规格中的两列，保留原始台账和标识。**不**由其他轮形套用宽度，不猜测市场是否仍提供某硬度。

### Independent

[Independent 官方尺寸及各型号说明](https://independenttrucks.com/trucks)：144 的实际轴宽 8.25 英寸，厂家建议板宽 8.2–8.375 英寸。Stage 11 Forged Hollow 高 53.5 mm、MiD Standard 高 52 mm，已有 Stage 11 Standard 高 55 mm。厂家建议范围只作解释，不自动写成所有构造的硬适配规则。新款仅预置这档，不自动创建颜色、包装、其他尺寸或商品链接。

### Bones

[Bones REDS 8 粒装官方页](https://bonesbearings.com/bonesr-redsr-skateboard-bearings-8-pack)：明确型号和包装，商家 SKU 为 BSACBR88。仅添加海外渠道，当前国内配送、库存、税费不确认。美元旧报价留在历史价格里，不折算为人民币。

### NHS

[NHS Skate Direct 的 Santa Cruz Classic Dot 8.00](https://nhsskatedirect.com/products/8-00in-x-31-62in-classic-dot-santa-cruz-skateboard-deck-11117701) 显示 8.00 × 31.62 英寸，官方配送说明列出的目的地不包括中国大陆。按海外商品页而非国内或精确商家 SKU 直达显示；没有证明可独立读取的商家规格编号，不按网址后缀代填。

### DBH

[DBH 官方产品目录](https://www.dobyheart.com/product.html) 确实列出 52 mm / 100A 技巧轮。页面是品牌列表，不能证明某一包装、库存或可购买的具体商品页。保留为可核对规格来源，不把目录改名为购买按钮。
