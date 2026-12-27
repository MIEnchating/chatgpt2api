package httpapi

import (
	"bytes"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"chatgpt2api/internal/protocol"
)

func videoMarkdownFixture() string {
	section := func(id, fields string) string {
		return fmt.Sprintf("### `%s`\n支持纯文字、参考图。\n- 提交：`POST https://video.example/v1/videos`（JSON）\n"+
			"#### 参数\n| `model` | 必填，`%s` |\n| `prompt` | 必填，提示词 |\n%s\n"+
			"#### 查询与下载\n{\"id\":\"task\",\"status\":\"queued\"}\n"+
			"`GET https://video.example/v1/videos/{task_id}`，`status` 依次为 `queued` → `in_progress` → `completed`（或 `failed`）\n"+
			"`GET https://video.example/v1/videos/{task_id}/content`（带同一个 API Key）\n", id, id, fields)
	}
	return "# API\n## 1. 快速开始\n### 1.1 鉴权\nAuthorization: Bearer <KEY>\n" +
		"## 3. 视频统一流程\n所有视频模型都走同一套接口\n{\"model\":\"unrelated-example\"}\n## 6. 视频模型详解\n" +
		section("example-a", "| `seconds` | 4–6 / 10 的整数 |\n| `image_urls` | 参考图链接数组，最多 3 张 |") +
		section("test B", "| `duration` | 1–15 的整数 |\n| `resolution` | `480p横` / `480p竖` |\n| `ref_image_0` … `ref_image_8` | 依次填写 |")
}

func TestVideoContractMarkdownImport(t *testing.T) {
	app := newTestApp(t)
	defer app.Close()
	if _, err := app.config.Update(map[string]any{"text_models": []string{"test-parser"}, "default_text_model": "test-parser"}); err != nil {
		t.Fatal(err)
	}
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	writer.WriteField("generate_plugin", "false")
	writer.WriteField("source_type", "file")
	file, err := writer.CreateFormFile("file", "catalog.md")
	if err != nil {
		t.Fatal(err)
	}
	fmt.Fprint(file, videoMarkdownFixture()+"\n## 7. 图片模型\n"+strings.Repeat("image", 40000))
	writer.Close()
	req := httptest.NewRequest(http.MethodPost, "/api/admin/video-model-contracts/import", &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	setRequestAuthCookie(req, adminSessionToken(t, app))
	res := httptest.NewRecorder()
	app.Handler().ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatalf("status %d: %.500s", res.Code, res.Body.String())
	}
	var response videoContractImportResponse
	if err := json.Unmarshal(res.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if len(response.Contracts) != 1 || len(response.DryRun) != 1 || len(response.Warnings) == 0 {
		t.Fatalf("missing structured import: %.500s", res.Body.String())
	}
	contract, run := response.Contracts[0], response.DryRun[0]
	if len(contract.Models) != 2 || contract.Provider != nil || run.ModelsTested != 2 || !run.Passed || !run.EvidenceComplete || run.ReviewPassed || len(run.ReviewIssues) == 0 {
		t.Fatalf("unexpected review: %+v", run)
	}
	a, ok := protocol.ResolveVideoModelContract(contract, "example-a")
	if !ok || a.Request.DurationField != "seconds" || a.Capability.References.Image != 3 || protocol.VideoDurationSupported(a.Capability, 7) || !protocol.VideoDurationSupported(a.Capability, 10) {
		t.Fatalf("incorrect first profile: %#v", a)
	}
	b, ok := protocol.ResolveVideoModelContract(contract, "test B")
	if !ok || b.Request.DurationField != "duration" || b.Capability.DefaultResolution != "480p横" || b.Capability.References.Image != 1 || b.Request.ReferenceValueType != "scalar" || b.Request.ReferenceImagesField != "ref_image_0" {
		t.Fatalf("incorrect second profile: %#v", b)
	}
}

func TestVideoContractMarkdownRejectsUnsupportedEvidence(t *testing.T) {
	content := videoMarkdownFixture()
	if draft, _ := videoMarkdownCatalogDraft(strings.Replace(content, "completed", "unknown", 1), false); draft != "" {
		t.Error("incomplete query protocol accepted")
	}
	if draft, err := videoMarkdownCatalogDraft(strings.Replace(content, "4–6", "4–99999999", 1), false); draft != "" || err == nil {
		t.Error("unbounded duration accepted")
	}
	contract := protocol.DefaultVideoContracts()[0]
	contract.Models = []string{"unrelated-example"}
	output, _ := json.Marshal(map[string]any{"contracts": []protocol.VideoModelContract{contract}})
	if _, err := decodeGeneratedVideoModelContracts(string(output), content); err == nil || !strings.Contains(err.Error(), "示例") {
		t.Fatalf("accepted example-only model: %v", err)
	}
	placeholders := `POST /v1/videos {"model":"video-model"} {"model":"video-draft-model"}`
	if !videoContractOnlyPlaceholders(placeholders) || videoContractOnlyPlaceholders(placeholders+` {"model":"valid-42"}`) {
		t.Error("placeholder catalog misclassified")
	}
}
