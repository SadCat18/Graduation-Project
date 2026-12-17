# SkateHub 上线前检查

[新版改动与回归报告](./liquid-glass-ux-1217.md)

## 已验证

- Vue 生产构建成功；Chromium 端到端 145/145，前端单测 296/296，契约检查 39/39，Java 回归 508/508。320/390px 浅深主题下，Chromium 和 WebKit WPE 两套独立触摸抽查各 16/16。不是手机真机验收。
- 使用 JDK 17 和 Maven 成功打包 `target/skatehub-1.0.0.jar`。此次离线打包 SHA-256：`1cea85cc6d85434a071ac63b4644c2e0881e1796fb0b1f932f961ce58e73ca76`。该 SHA 只标识这次产物，不要求另一次打包时间戳相同。
- 从上述 JAR 启动隔离服务：健康检查 UP；活动、帖子、快讯、资讯、动作库返回 HTTP/业务码 200；未登录访问个人资料返回 401，七项均通过。使用内存 H2，关闭 Flyway、Redis 健康和限流、资讯同步，不连生产数据库或外部服务。
- 与本次基线 `22c58a5` 相比，Dockerfile、Compose、Nginx、环境配置示例、依赖锁、Flyway V1–V21 和腾讯云部署脚本均未修改。无需为本次改动新增环境变量或迁移，原有迁移配置不变。部署脚本语法及 Compose YAML 静态检查通过。

## 切流前确认

1. 使用当前配置重建前后端，不直接把本地测试 `dist` 替换到线上。前端地图 Key 在构建时通过 `AMAP_KEY` 注入，Nginx 的高德安全代码继续走现有配置。
2. 在独立预发布环境，先运行 `docker compose --env-file deploy/docker/.env -f deploy/docker/docker-compose.yml config --quiet` 校验配置，再按[原 Docker 部署流程](./tencent-cloud-deploy.md)构建启动。现有 Compose 容器名固定，不能只换端口就在生产主机上平行启动一套。
3. 切流前实际核对健康检查、登录和详情刷新、手机私信及保护附件、高德地图与 AI 回答。原有四条课程视频缺真实播放地址，已改成文字课，不应视为线上视频已恢复。
4. 保留上一套前后端镜像、现有数据库及上传／私信附件卷备份。发现阻断优先成对回退前后端；不要用删除卷的方式回退。

本轮未执行生产部署、读取线上凭据或连接线上数据。未在生产同配置的 Docker、MySQL、Redis 环境实跑，不能用本地全绿替代切流前验证。
