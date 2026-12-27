package httpapi

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
)

// Only resolve numeric dependencies listed by a documentation route and its
// own Rspack filename map. No expressions from a script are evaluated.
var (
	videoDocsRoute        = regexp.MustCompile(`\("(/docs/(?:api/videos/?)?)"\)\(\{component:[^;{}]{1,100}?Promise\.all\(\[([^\]]+)\]\)`)
	videoDocsDependency   = regexp.MustCompile(`\.e\(([0-9]+)\)`)
	videoDocsAssetMap     = regexp.MustCompile(`\.u=\w+=>"static/js/async/"\+\w+\+"\."\+\(\{([^}]+)\}\)\[\w+\]\+"\.js"`)
	videoDocsAssetHash    = regexp.MustCompile(`(?:^|,)([0-9]+):"([a-f0-9]{6,64})"`)
	videoDocsMarkdownPath = regexp.MustCompile(`["'](/downloads/docs/[a-zA-Z0-9._-]+\.md)["']`)
)

func videoDocumentationChunks(script []byte, base *url.URL) []*url.URL {
	mapping := videoDocsAssetMap.FindSubmatch(script)
	if mapping == nil {
		return nil
	}
	var deps []byte
	for _, route := range videoDocsRoute.FindAllSubmatch(script, -1) {
		if strings.HasSuffix(strings.TrimRight(string(route[1]), "/"), "/videos") {
			deps = route[2]
			break
		}
		deps = route[2]
	}
	if deps == nil {
		return nil
	}
	hashes := map[string]string{}
	for _, m := range videoDocsAssetHash.FindAllSubmatch(mapping[1], -1) {
		hashes[string(m[1])] = string(m[2])
	}
	// The route component follows its shared dependencies.
	ids := videoDocsDependency.FindAllSubmatch(deps, maxVideoContractDocumentScripts+1)
	var urls []*url.URL
	for i := len(ids) - 1; i >= 0; i-- {
		id := string(ids[i][1])
		if hash := hashes[id]; hash != "" {
			urls = append(urls, &url.URL{Scheme: base.Scheme, Host: base.Host, Path: "/static/js/async/" + id + "." + hash + ".js"})
			delete(hashes, id)
		}
	}
	return urls
}

var (
	videoDocsParameter = regexp.MustCompile(`\{name:"([^"]+)",type:"([^"]+)",required:!([01]),descriptionKey:"([^"]+)"\}`)
	videoDocsStatus    = regexp.MustCompile(`\{status:"(queued|in_progress|completed|failed)",descriptionKey:"([^"]+)",keepPolling:`)
	videoDocsExample   = regexp.MustCompile("`(curl [^`]+|# Query [^`]+)`")
)

func videoDocumentationTables(chunks []string) string {
	var body strings.Builder
	var create, query bool
	seen := map[string]bool{}
	for _, chunk := range chunks {
		create = create || strings.Contains(chunk, `method:"POST",path:"/v1/videos"`)
		query = query || strings.Contains(chunk, `method:"GET",path:"/v1/videos/{task_id}"`)
		for _, table := range strings.Split(chunk, "}]") {
			if !strings.Contains(table, `name:"task_type"`) && !strings.Contains(table, `name:"metadata.url"`) && !strings.Contains(table, `name:"task_id"`) {
				continue
			}
			for _, field := range videoDocsParameter.FindAllStringSubmatch(table+"}", -1) {
				fmt.Fprintf(&body, "%s (%s, required=%t) %s\n", field[1], field[2], field[3] == "0", field[4])
			}
		}
		for _, status := range videoDocsStatus.FindAllStringSubmatch(chunk, -1) {
			if !seen[status[1]] {
				fmt.Fprintf(&body, "%s %s\n", status[1], status[2])
				seen[status[1]] = true
			}
		}
		for _, example := range videoDocsExample.FindAllStringSubmatch(chunk, -1) {
			if strings.Contains(example[1], "/v1/videos") {
				fmt.Fprintf(&body, "\n%s\n", example[1])
			}
		}
	}
	if !create || !query || body.Len() == 0 {
		return ""
	}
	return "POST /v1/videos\nGET /v1/videos/{task_id}\n" + body.String()
}

var videoExampleModel = regexp.MustCompile(`"model"\s*:\s*"([^"]+)"`)
var videoPlaceholderID = regexp.MustCompile(`^video-(?:(?:draft|finalize|upscale|edit|extend)-)?model$`)

func videoContractOnlyPlaceholders(content string) bool {
	if !strings.Contains(content, "/v1/videos") || strings.Count(content, "## 入口文档 ") > 1 || videoMarkdownModelHeading.MatchString(content) {
		return false
	}
	models := videoExampleModel.FindAllStringSubmatch(content, -1)
	for _, m := range models {
		if !videoPlaceholderID.MatchString(m[1]) {
			return false
		}
	}
	return len(models) > 0 && (strings.Contains(content, "A model name enabled for the current API key") || strings.Contains(content, "video-draft-model"))
}
