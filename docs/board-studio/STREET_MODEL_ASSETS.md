# 街式工作室的 5 个尺寸参考 GLB

这次只接入原创的 5 个结构参考 GLB。没有新建或改写目录商品，不自动导入、发布或改动数据库，不以图像作为客户购买、库存或安装的证明。模型和纹理不包含品牌原图、徽标或扫描网格；与仓库同按 MIT 许可证维护，商品名仅对应可核对的参考型号。

| 目录型号键 | 本批资产依据 |
| --- | --- |
| `DECK-001--width-8-25-length-31-95-wheelbase-14-25` | [Skeleton Silver Foil FLIGHT 官方规格](https://powell-peralta.com/powell-peralta-skeleton-silver-foil-flight-skateboard-deck-8-25-k26)（DCGAFLTSKS825F26）：Shape 243/K26，8.25″ × 31.95″，轮座参考轴距 14.25″；无 Skeleton Silver Foil 原图。已验证与 [此前试配的 Spencer Semien 同模规格](https://powell-peralta.com/powell-peralta-spencer-semien-dreads-flight-skateboard-deck-8-25-x-31-95-shape-243-k26) 一致，GLB 元数据仍保留试配出处。 |
| `TRUCK-001--size-144-stage-11-standard`、`TRUCK-001--size-149-stage-11-standard` | [NHS 的 Independent Stage 11 Polished Standard 产品规格](https://nhsskatedirect.com/products/stage-11-polished-standard-skateboard-trucks-independent)：标称 55 mm；总轴宽分别为 8.25″、8.50″。两桥同示意壳、同材质，只比较长度，不用 Mid 或 Hollow 桥体代替。 |
| `WHEEL-001--diameter-52-hardness-99a-shape-formula-four-classic`、`WHEEL-001--diameter-54-hardness-99a-shape-formula-four-classic` | [Spitfire Formula Four Classic 官方表](https://www.spitfirewheels.com/formulafour/)：轮径/全宽/轮面宽分别是 52/32/15.5 和 54/33.5/16.5 mm。参考 99 Duro 型号，轮面宽是厂家所列标称 Riding Surface，不代表受载实测接地宽。 |

## 接入边界

`frontend/src/studio/streetModelRegistry.js` 只按类别加型号键精确匹配，并对比收到的数值字段。缺少必要字段、旧数据冲突、相似型号或类别不符均使用原有程序化模型。不会用场景默认值、搜索相似、其他半径或另一 SKU 来掩盖冲突。其他配件和已有 2D 降级路径不变。本地示范只补齐两种 Classic 轮的官方轮面宽，不是新增商品。

特别是原参考 v2 的 52 mm 轮面宽为 15.6 mm，54 mm 轮宽/轮面宽为 33.6/16.4 mm；这些旧目录值不会静默换成 GLB。这两条记录要用具体 GLB，需要先走原有管理员导入预检和人工确认，使用 [已存在的 pilot 运维说明](../equipment-data/STUDIO_STARTER_PILOT.md) 和其候选数据。不要因新版结构可视图重导整库。若数据有新冲突，应继续使用通用模型并按已有流程核对。已保存配置不改写。

## 资产接口

资产都位于 `frontend/public/board-studio/parts/v1/`。所有图像在 GLB 内部，无远程纹理依赖。新材质或几何用新版本路径而不是替换原路径。registry 固定文件 SHA-256、字节数、尺寸、来源和锚点；`streetModelRegistry.spec.js` 对实际仓库二进制核对 GLB 2 头部、内嵌资源和 SHA。

坐标为右手系米制，X 为桥轴、Y 向上、Z 指鼻端，进入现有工作室厘米场景乘 100。板原点在上表面中心，桥锚点在其底面；前后桥按 Y 轴 0/π 复用；一只轮轴心在局部原点，左侧绕 Y 轴 π。安装孔偏置、材料外观、具体翘度和轮肩都是演示假设，不能用来替代实物测量。轮轴每侧的预留用于视图组织，不是安全间隙。
