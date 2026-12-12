# 构建与本地运行

路径相对于仓库根目录。启动、重启、构建或容器验证前读取。

## 源码开发

- 启停前核对 PID、工作目录、监听端口、systemd 服务、cgroup 和 Docker 容器，确认服务用途，避免误操作正式服务。
- 复用已有服务，同一项目、同一类型和端口只运行一个实例。不为绕过端口冲突擅自换端口。确需隔离环境时，记录用途并使用未占用端口。
- 日常运行源码。后端在仓库根目录运行 `PORT=8090 go run ./internal`，前端在 `web/` 运行 `VITE_BACKEND_URL=http://127.0.0.1:8090 npm run dev`。Vite 监听 `127.0.0.1:8002`，远程开发通过 SSH 端口转发访问。
- 修改 Go 代码后重启对应的开发进程。前端优先使用 Vite HMR，避免无故重启。
- 测试与手工验证优先复用开发服务，测试数据需隔离。追踪并在任务结束时清理本次启动的临时服务、浏览器、worker 和编译进程。

## 构建与部署

- 在 `web/` 运行 `npm run build`，类型检查通过后生成 `internal/web/dist`。验证范围见[根目录规范](../../AGENTS.md)。
- Docker、编译后的二进制和 `vite preview` 仅用于部署、发布或构建验证。嵌入前端资源的构建命令为 `go build -tags=embed -o chatgpt2api ./internal`。
- 本地镜像使用 `docker build -t chatgpt2api:local .` 构建。使用已发布镜像和 `.env` 部署时，依次运行 `docker compose pull` 和 `docker compose up -d`。
