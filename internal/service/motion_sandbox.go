package service

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type motionInspection struct {
	Soundtrack string           `json:"soundtrack,omitempty"`
	Feedback   string           `json:"feedback"`
	Cuts       string           `json:"cuts"`
	Frames     []MotionSnapshot `json:"frames"`
	Index      string           `json:"index"`
}

func ProduceMotion(taskCtx context.Context, p MotionProduction, ask MotionModel, report MotionReport, store func(*os.File) error) (MotionArtifact, error) {
	prepareCtx, cancel := MotionPreparationContext(taskCtx)
	defer cancel()
	if p.Renderer == Remotion {
		if _, err := os.Stat("motion/node_modules/.motion-host/index.html"); err != nil {
			return MotionArtifact{}, errors.New("请先运行 npm run build --prefix motion 构建 Remotion 引擎")
		}
	}
	if err := checkMotionRuntime(prepareCtx); err != nil {
		return MotionArtifact{}, err
	}
	artifact, err := p.produce(prepareCtx, ask, report, func(ctx context.Context, p MotionProduction, render bool, progress func(MotionProgress)) (motionInspection, error) {
		release, err := acquireMotionSlot(ctx)
		if err != nil {
			return motionInspection{}, err
		}
		defer release()
		if render {
			ctx = taskCtx
		}
		return runMotionSandbox(ctx, p, render, progress, store)
	})
	if errors.Is(err, context.DeadlineExceeded) && prepareCtx.Err() != nil && taskCtx.Err() == nil {
		return artifact, errors.New("制作准备超时，未进入导出阶段，请检查模型响应和渲染队列")
	}
	return artifact, err
}

func checkMotionRuntime(ctx context.Context) error {
	for _, name := range []string{"bwrap", "prlimit", "node", "ffmpeg", "ffprobe", firstNonEmpty(os.Getenv("PRODUCER_HEADLESS_SHELL_PATH"), "google-chrome")} {
		if _, err := exec.LookPath(name); err != nil {
			return fmt.Errorf("动画工程缺少运行依赖 %s，请检查代码动画部署", filepath.Base(name))
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "bwrap", "--unshare-all", "--unshare-user", "--disable-userns", "--die-with-parent", "--clearenv", "--ro-bind", "/usr/bin", "/usr/bin", "--ro-bind", "/usr/lib", "/usr/lib", "--ro-bind-try", "/usr/lib64", "/usr/lib64", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64", "--chdir", "/", "--", "/usr/bin/true")
	if err := cmd.Run(); err != nil {
		return errors.New("无法启动动画沙箱，请检查 bubblewrap 版本和服务的 Linux 用户命名空间权限")
	}
	return nil
}

// Each run has a private network, PID namespace, temporary filesystem and output directory.
// The model only writes browser sources. No host shell, model credentials or application data enter this namespace.
// Parallel workers report frame counts, not an ordered playback cursor.
func (b MotionBrief) capturePosition(captured int) int {
	if captured <= 0 || captured >= b.Seconds*b.FPS {
		return 0
	}
	for i := len(b.Shots) - 1; i >= 0; i-- {
		if b.Shots[i].Start <= float64(captured-1)/float64(b.FPS) {
			return i + 1
		}
	}
	return 0
}

func runMotionSandbox(ctx context.Context, p MotionProduction, render bool, progress func(MotionProgress), store func(*os.File) error) (motionInspection, error) {
	var result motionInspection
	width, height, err := motionDimensions(p.Brief.Size, p.Brief.Resolution, p.Brief.Seconds, p.Brief.FPS)
	if err != nil {
		return result, err
	}
	if err := p.validateFiles(p.Files); err != nil {
		return result, err
	}
	root, err := filepath.Abs("motion")
	if err != nil {
		return result, err
	}
	browser, err := exec.LookPath(firstNonEmpty(os.Getenv("PRODUCER_HEADLESS_SHELL_PATH"), "google-chrome"))
	if err != nil {
		return result, errors.New("需要设置 PRODUCER_HEADLESS_SHELL_PATH 指向 Chrome 或 Chromium")
	}
	browser, err = filepath.EvalSymlinks(browser)
	if err != nil {
		return result, err
	}
	out, err := os.MkdirTemp("", "motion-output-*")
	if err != nil {
		return result, err
	}
	defer os.RemoveAll(out)
	const checkLimit = 150 * time.Second
	var cancel context.CancelFunc
	var observe func(string)
	if render {
		ctx, cancel, observe = monitorMotionRender(ctx, p.Brief.Seconds*p.Brief.FPS, func(percent, captured int) {
			progress(MotionProgress{Percent: percent, Shot: p.Brief.capturePosition(captured)})
		})
	} else {
		ctx, cancel = context.WithTimeout(ctx, checkLimit)
		observe = func(line string) {
			value, ok := strings.CutPrefix(line, "shot=")
			if !ok || progress == nil {
				return
			}
			if shot, err := strconv.Atoi(value); err == nil && shot >= 0 && shot <= len(p.Brief.Shots) {
				progress(MotionProgress{Shot: shot})
			}
		}
	}
	defer cancel()
	args := []string{
		"--unshare-all", "--unshare-user", "--disable-userns", "--uid", "1000", "--gid", "1000", "--cap-drop", "ALL", "--new-session", "--die-with-parent",
		"--ro-bind", "/usr/bin", "/usr/bin", "--ro-bind", "/usr/lib", "/usr/lib", "--ro-bind-try", "/usr/lib64", "/usr/lib64",
		"--ro-bind", "/usr/share", "/usr/share", "--ro-bind-try", "/usr/local/bin/node", "/usr/local/bin/node", "--symlink", "usr/bin", "/bin", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64",
		"--ro-bind", "/etc/alternatives", "/etc/alternatives", "--ro-bind", "/etc/fonts", "/etc/fonts", "--ro-bind-try", "/etc/ld.so.cache", "/etc/ld.so.cache",
		"--ro-bind-try", "/opt/google/chrome", "/opt/google/chrome", "--dev", "/dev", "--proc", "/proc", "--size", "3221225472", "--tmpfs", "/tmp",
		"--bind", out, "/out", "--chdir", "/tmp", "--clearenv", "--setenv", "HOME", "/tmp", "--setenv", "PATH", "/usr/local/bin:/usr/bin:/bin",
		"--setenv", "LANG", "C.UTF-8", "--setenv", "PRODUCER_HEADLESS_SHELL_PATH", browser,
	}
	for _, name := range []string{"node_modules", "studio.mjs", "remotion.mjs", "review.mjs", "progress.mjs", "fonts", "fonts.css"} {
		args = append(args, "--ro-bind", filepath.Join(root, name), "/motion/"+name)
	}
	if p.Renderer == Remotion {
		// Resolve only the in-namespace media server, without exposing host DNS or network.
		args = append(args, "--ro-bind", filepath.Join(root, "hosts"), "/etc/hosts")
	}
	if len(p.Images) > 0 {
		args = append(args, "--ro-bind", p.ImageDir, "/originals")
	}
	args = append(args, "--", "prlimit", "--core=0", "--nofile=1024", "--fsize=536870912")
	// CPU seconds accumulate across Chromium's software rendering threads.
	// Use the progress watchdog for exports, keeping the preflight CPU limit.
	if !render {
		args = append(args, "--cpu=900")
	}
	args = append(args, "--", "node", "--max-old-space-size=1024", "/motion/studio.mjs")
	cmd := exec.CommandContext(ctx, "bwrap", args...)
	cmd.Env = []string{"PATH=/usr/local/bin:/usr/bin:/bin"}
	cmd.WaitDelay = 2 * time.Second
	input, err := json.Marshal(map[string]any{"renderer": p.Renderer, "brief": p.Brief, "files": p.Files, "images": p.Images, "width": width, "height": height, "render": render})
	if err != nil {
		return result, err
	}
	cmd.Stdin = bytes.NewReader(input)
	pipe, err := cmd.StdoutPipe()
	if err != nil {
		return result, err
	}
	var stderr bytes.Buffer
	cmd.Stderr = &limitedMotionLog{buffer: &stderr}
	if err := cmd.Start(); err != nil {
		return result, err
	}
	scanner := bufio.NewScanner(pipe)
	scanner.Buffer(make([]byte, 64<<10), 5<<20)
	for scanner.Scan() {
		observe(scanner.Text())
	}
	if scanner.Err() != nil {
		cancel()
	}
	err = cmd.Wait()
	if !render && ctx.Err() == context.DeadlineExceeded {
		return motionInspection{Feedback: fmt.Sprintf("工程检查超过 %.0f 秒，请检查运行负载、绘制开销和音轨节点数量。", checkLimit.Seconds())}, nil
	}
	if ctx.Err() != nil {
		return result, context.Cause(ctx)
	}
	if err != nil {
		if strings.Contains(stderr.String(), "bwrap:") {
			return result, errors.New("无法启动动画沙箱，请检查 bubblewrap 和 Linux 用户命名空间权限")
		}
		return result, fmt.Errorf("动画工程运行失败，请检查 Chromium、FFmpeg 和 motion 依赖 (%w)", err)
	}
	// Read only named regular outputs after all child processes have exited.
	dir, err := os.OpenRoot(out)
	if err != nil {
		return result, err
	}
	defer dir.Close()
	name := "check.json"
	if render {
		name = "film.mp4"
	}
	info, err := dir.Lstat(name)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 || info.Size() > 512<<20 {
		return result, errors.New("未收到有效的动画工程输出")
	}
	f, err := dir.Open(name)
	if err != nil {
		return result, err
	}
	defer f.Close()
	if render {
		return result, store(f)
	}
	if err := json.NewDecoder(io.LimitReader(f, 12<<20)).Decode(&result); err != nil {
		return result, errors.New("工程检查报告无效")
	}
	if len(result.Frames) > 0 {
		if !strings.HasPrefix(result.Cuts, "data:image/jpeg;base64,") || len(result.Cuts) > 2<<20 {
			return result, errors.New("分镜首尾帧对照图无效")
		}
		if len(result.Frames) != 2*len(p.Brief.Shots) {
			return result, errors.New("分镜抽帧数量错误")
		}
		for _, frame := range result.Frames {
			if !strings.HasPrefix(frame.Image, "data:image/jpeg;base64,") || len(frame.Image) > 256<<10 || frame.Time < 0 || frame.Time >= float64(p.Brief.Seconds) {
				return result, errors.New("分镜抽帧无效")
			}
		}
	}
	return result, nil
}

type limitedMotionLog struct{ buffer *bytes.Buffer }

func (l *limitedMotionLog) Write(b []byte) (int, error) {
	l.buffer.Write(b[:min(len(b), 8192-l.buffer.Len())])
	return len(b), nil
}
