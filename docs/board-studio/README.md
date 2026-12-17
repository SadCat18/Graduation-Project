# SkateHub 3D 装板工作室开发分支

这里是已经评议的街式双翘 UI 原型和建模草稿，不是当前站点功能。分支不改现有路由、前端依赖、数据库或 API，也不应作为本次网站部署分支。

- 直接在浏览器打开 [prototype.html](prototype.html) 可试桌面和手机布局、整板／俯视／拆解／侧面视图、144↔149 选件状态、还原、亮暗。HTML 内嵌自己渲染的图片，不连站点或商家。试换现在只改变原型选项，实时几何变化留给正式 Vue + Three.js 实现。
- [render_street_deck.py](render_street_deck.py) 是可复现的原创 Blender 场景。Blender 4.3 下用 `blender -b --python docs/board-studio/render_street_deck.py -- hero exploded side top` 渲染；默认写入系统临时目录下 `skatehub-board-studio-renders`，可用 `BOARD_RENDER_DIR` 覆盖。
- [交互与数据讨论](design.md) 分清配件档案、可复用几何和规格级购买渠道。几何比例参考 [Powell Peralta Shape 243 K26](https://powell-peralta.com/powell-peralta-spencer-semien-dreads-flight-skateboard-deck-8-25-x-31-95-shape-243-k26)，原创轮廓和翘角不等于厂商模具。144/149 的推荐板宽，以 [Independent](https://independenttrucks.com/trucks#size-chart) 和 [NHS](https://nhsskatedirect.com/products/stage-11-polished-standard-skateboard-trucks-independent) 分别列明；轴宽差不能理解为轮子实际伸出。
- 后续先做参数化 WebGL2 场景和 144→149→还原完整链路，再按真实规格建档扩库。首个 3D 视图新增传输不超过 1.5 MB、真实测试手机拖动稳定 30 fps 以上为首轮目标；无 WebGL2 保留三视图、选件、比较及渠道。目标尚未实机验收。
