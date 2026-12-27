package httpapi

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
)

const (
	maxVideoContractDocumentPages = 24
	maxVideoContractDocumentLinks = 200
	maxVideoContractIndexBytes    = 1 << 20
)

var videoContractMarkdownLinkPattern = regexp.MustCompile(`\[([^\]\r\n]+)\]\(([^)\s]+)\)`)
var videoContractOpenAPIReferencePattern = regexp.MustCompile(`(?i)(?:spec-url|specurl|url)\s*[:=]\s*["']([^"']*(?:openapi|swagger|api-docs)[^"']*)["']`)

type videoContractHTTPClient interface {
	Do(*http.Request) (*http.Response, error)
}

type fetchedVideoContractDocument struct {
	data        []byte
	name        string
	contentType string
	url         *url.URL
}

type videoContractDocumentLink struct {
	name    string
	context string
	url     *url.URL
	index   int
}

type videoContractDocumentSite struct {
	baseURL        *url.URL
	remainingBytes int
	links          []videoContractDocumentLink
}

func normalizeVideoContractDocumentURLs(values []string) ([]string, error) {
	targets := make([]string, 0, len(values))
	seen := map[string]bool{}
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		if !isPublicReferenceURL(value) {
			return nil, fmt.Errorf("第 %d 个文档地址无效，请提供公网可访问的 HTTP 或 HTTPS 链接", len(targets)+1)
		}
		target, _ := url.Parse(value)
		target.Fragment, target.RawFragment = "", ""
		value = target.String()
		if !seen[value] {
			seen[value] = true
			targets = append(targets, value)
		}
	}
	if len(targets) == 0 || len(targets) > maxVideoContractDocumentPages {
		return nil, fmt.Errorf("请提供 1-%d 个文档地址", maxVideoContractDocumentPages)
	}
	return targets, nil
}

func fetchVideoContractDocumentSources(ctx context.Context, targets []string, client videoContractHTTPClient) (string, videoContractImportSource, error) {
	var content strings.Builder
	source := videoContractImportSource{Type: "url", Name: fmt.Sprintf("%d 份链接文档", len(targets))}
	site := &videoContractDocumentSite{remainingBytes: maxVideoContractDocumentBytes}
	seen := map[string]bool{}
	for _, target := range targets {
		seen[target] = true
	}
	for index, target := range targets {
		if err := ctx.Err(); err != nil {
			return "", videoContractImportSource{}, err
		}
		text, document, err := fetchVideoContractDocumentSet(ctx, target, client)
		if err != nil {
			return "", videoContractImportSource{}, fmt.Errorf("读取第 %d 份文档失败：%w", index+1, err)
		}
		text = prepareVideoContractMarkdown(text, &document)
		site.remainingBytes -= document.documentBytes
		if site.remainingBytes < 0 {
			return "", videoContractImportSource{}, errors.New("链接文档总大小不能超过 8 MB，请减少文档地址")
		}
		fmt.Fprintf(&content, "## 入口文档 %d：%s\n来源：%s\n\n%s\n\n", index+1, document.Name, target, text)
		if utf8.RuneCountInString(content.String()) > maxVideoContractDocumentCharacters {
			return "", videoContractImportSource{}, errors.New("合并后的文档超过字符上限，请减少文档地址")
		}
		source.Warnings = append(source.Warnings, document.Warnings...)
		if document.Site == nil {
			continue
		}
		if site.baseURL == nil {
			site.baseURL = document.Site.baseURL
		}
		for _, link := range document.Site.links {
			if !seen[link.url.String()] {
				seen[link.url.String()] = true
				link.index = len(site.links) + 1
				site.links = append(site.links, link)
			}
		}
	}
	if len(site.links) > maxVideoContractDocumentLinks {
		source.Warnings = append(source.Warnings, fmt.Sprintf("合并后有 %d 个候选页面，仅提供前 %d 个", len(site.links), maxVideoContractDocumentLinks))
		site.links = site.links[:maxVideoContractDocumentLinks]
	}
	if len(site.links) > 0 {
		source.Site = site
	}
	return strings.TrimSpace(content.String()), source, nil
}

func fetchVideoContractDocumentSet(ctx context.Context, value string, client videoContractHTTPClient) (string, videoContractImportSource, error) {
	initial, err := fetchVideoContractURL(ctx, value, maxVideoContractDocumentBytes, client)
	if err != nil {
		return "", videoContractImportSource{}, err
	}
	initialContent, err := extractVideoContractDocument(initial.data, initial.name, initial.contentType)
	if err != nil {
		return "", videoContractImportSource{}, err
	}
	remainingBytes := maxVideoContractDocumentBytes - len(initial.data)
	links := make([]videoContractDocumentLink, 0)
	loadingShell := isVideoContractHTML(initial.contentType, initial.name) && videoContractHTMLIsLoadingShell(initial.data)
	if loadingShell {
		// Loading placeholders and navigation are not API documentation.
		initialContent = ""
		body, source, err := discoverVideoContractDynamicDocument(ctx, initial, &remainingBytes, client)
		if err != nil {
			return "", videoContractImportSource{}, fmt.Errorf("读取动态文档失败：%w", err)
		}
		if body != "" {
			return body, source, nil
		}
	}

	if isVideoContractLLMSIndex(initial.url) {
		links = discoverVideoContractMarkdownLinks(string(initial.data), initial.url)
	} else {
		for _, indexURL := range videoContractLLMSIndexURLs(initial.url) {
			if remainingBytes <= 0 {
				break
			}
			limit := min(remainingBytes, maxVideoContractIndexBytes)
			index, fetchErr := fetchVideoContractURL(ctx, indexURL.String(), limit, client)
			if fetchErr != nil || !sameHTTPOrigin(initial.url, index.url) {
				continue
			}
			remainingBytes -= len(index.data)
			links = append(links, discoverVideoContractMarkdownLinks(string(index.data), index.url)...)
		}
		if isVideoContractHTML(initial.contentType, initial.name) {
			links = append(links, discoverVideoContractHTMLLinks(initial.data, initial.url)...)
		}
	}

	links = uniqueVideoContractDocumentLinks(links, initial.url)
	if len(links) == 0 {
		if loadingShell {
			return "", videoContractImportSource{}, errors.New(videoContractDynamicPageError)
		}
		if strings.TrimSpace(initialContent) == "" {
			return "", videoContractImportSource{}, errors.New("链接页面没有可读取的正文或相关文档链接；若正文需要 JavaScript 加载，请提供 Markdown、OpenAPI 文档链接或上传文档")
		}
		return initialContent, videoContractImportSource{Type: "url", Name: initial.name, documentBytes: maxVideoContractDocumentBytes - remainingBytes}, nil
	}
	warnings := make([]string, 0, 1)
	if len(links) > maxVideoContractDocumentLinks {
		warnings = append(warnings, fmt.Sprintf("文档站包含 %d 个候选页面，仅向分析模型提供前 %d 个", len(links), maxVideoContractDocumentLinks))
		links = links[:maxVideoContractDocumentLinks]
	}
	for index := range links {
		links[index].index = index + 1
	}
	return initialContent, videoContractImportSource{
		Type: "url", Name: initial.name, Warnings: warnings, documentBytes: maxVideoContractDocumentBytes - remainingBytes,
		Site: &videoContractDocumentSite{baseURL: initial.url, remainingBytes: remainingBytes, links: links},
	}, nil
}

func fetchSelectedVideoContractDocuments(ctx context.Context, initialContent string, source videoContractImportSource, selected []int, client videoContractHTTPClient) (string, videoContractImportSource, error) {
	if source.Site == nil || len(selected) == 0 {
		if strings.TrimSpace(initialContent) == "" {
			return "", videoContractImportSource{}, errors.New("入口页面没有可读取的正文或所选接口详情；如果页面显示“加载中”，请提供公开文档数据接口或上传文档")
		}
		source.Site = nil
		return initialContent, source, nil
	}
	selectedSet := make(map[int]struct{}, len(selected))
	for _, index := range selected {
		if index < 1 || index > len(source.Site.links) {
			return "", videoContractImportSource{}, fmt.Errorf("文档规划返回了无效的候选编号 %d", index)
		}
		selectedSet[index] = struct{}{}
	}
	if len(selectedSet) > maxVideoContractDocumentPages {
		return "", videoContractImportSource{}, fmt.Errorf("文档规划选择的页面超过 %d 个", maxVideoContractDocumentPages)
	}
	remainingBytes := source.Site.remainingBytes
	sections := make([]string, 0, len(selectedSet))
	for _, link := range source.Site.links {
		if _, exists := selectedSet[link.index]; !exists {
			continue
		}
		name := strings.Join(strings.Fields(firstNonEmpty(link.name, link.url.Path)), " ")
		if remainingBytes <= 0 {
			return "", videoContractImportSource{}, fmt.Errorf("无法读取所选文档页面 %q：已达到文档总大小限制，已停止生成", name)
		}
		page, fetchErr := fetchVideoContractURL(ctx, link.url.String(), remainingBytes, client)
		if fetchErr != nil {
			return "", videoContractImportSource{}, fmt.Errorf("读取所选文档页面 %q 失败，已停止生成：%w", name, fetchErr)
		}
		if !sameHTTPOrigin(source.Site.baseURL, page.url) {
			return "", videoContractImportSource{}, fmt.Errorf("所选文档页面 %q 重定向到其他站点，已停止生成", name)
		}
		remainingBytes -= len(page.data)
		if isVideoContractHTML(page.contentType, page.name) && videoContractHTMLIsLoadingShell(page.data) {
			return "", videoContractImportSource{}, fmt.Errorf("所选文档页面 %q 没有可读取的正文：%s", name, videoContractDynamicPageError)
		}
		content, extractErr := extractVideoContractDocument(page.data, page.name, page.contentType)
		if extractErr != nil {
			return "", videoContractImportSource{}, fmt.Errorf("解析所选文档页面 %q 失败，已停止生成：%w", name, extractErr)
		}
		if strings.TrimSpace(content) == "" {
			return "", videoContractImportSource{}, fmt.Errorf("所选文档页面 %q 没有可读取的正文，已停止生成；请提供静态文档链接或上传文档", name)
		}
		sections = append(sections, "## 文档页面："+name+"\n\n"+content)
	}
	if len(sections) == 0 {
		return "", videoContractImportSource{}, errors.New("分析模型选择的文档页面均读取失败")
	}
	source.Name = fmt.Sprintf("%s（入口及 %d 个相关页面）", source.Site.baseURL.Hostname(), len(sections))
	source.Site = nil
	return "## 入口文档\n\n" + initialContent + "\n\n" + strings.Join(sections, "\n\n"), source, nil
}

func fetchVideoContractURL(ctx context.Context, value string, limit int, client videoContractHTTPClient) (fetchedVideoContractDocument, error) {
	parsed, err := url.Parse(value)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.Scheme != "http" && parsed.Scheme != "https" {
		return fetchedVideoContractDocument{}, errors.New("文档链接无效")
	}
	parsed.Fragment = ""
	parsed.RawFragment = ""
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, parsed.String(), nil)
	if err != nil {
		return fetchedVideoContractDocument{}, errors.New("文档链接无效")
	}
	req.Header.Set("User-Agent", "chatgpt2api-contract-import/1.0")
	req.Header.Set("Accept", "text/html,text/plain,text/markdown,application/json,application/yaml,application/vnd.openxmlformats-officedocument.wordprocessingml.document;q=0.9,*/*;q=0.1")
	response, err := client.Do(req)
	if err != nil {
		return fetchedVideoContractDocument{}, fmt.Errorf("读取文档链接失败: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fetchedVideoContractDocument{}, fmt.Errorf("文档链接返回 HTTP %d", response.StatusCode)
	}
	if limit <= 0 || response.ContentLength > int64(limit) {
		return fetchedVideoContractDocument{}, errors.New("链接文档不能超过总大小限制")
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, int64(limit)+1))
	if err != nil {
		return fetchedVideoContractDocument{data: data}, errors.New("读取文档内容失败")
	}
	if len(data) > limit {
		return fetchedVideoContractDocument{data: data}, errors.New("链接文档不能超过总大小限制")
	}
	finalURL := parsed
	if response.Request != nil && response.Request.URL != nil {
		resolved := *response.Request.URL
		finalURL = &resolved
	}
	if finalURL.Host == "" || finalURL.User != nil || finalURL.Scheme != "http" && finalURL.Scheme != "https" {
		return fetchedVideoContractDocument{}, errors.New("文档重定向地址无效")
	}
	finalURL.Fragment = ""
	finalURL.RawFragment = ""
	contentType := response.Header.Get("Content-Type")
	mediaType, _, _ := mime.ParseMediaType(contentType)
	if mediaType == "" || strings.EqualFold(mediaType, "application/octet-stream") {
		contentType = http.DetectContentType(data)
	}
	return fetchedVideoContractDocument{
		data:        data,
		name:        videoContractDocumentResponseName(response, finalURL),
		contentType: contentType,
		url:         finalURL,
	}, nil
}

func isVideoContractHTML(rawContentType, name string) bool {
	contentType, _, _ := mime.ParseMediaType(rawContentType)
	extension := strings.ToLower(path.Ext(name))
	return strings.EqualFold(contentType, "text/html") || strings.EqualFold(contentType, "application/xhtml+xml") || extension == ".html" || extension == ".htm"
}

func isVideoContractLLMSIndex(value *url.URL) bool {
	return value != nil && strings.EqualFold(path.Base(value.Path), "llms.txt")
}

func videoContractLLMSIndexURLs(base *url.URL) []*url.URL {
	if base == nil {
		return nil
	}
	directoryIndex := base.ResolveReference(&url.URL{Path: "llms.txt"})
	rootIndex := &url.URL{Scheme: base.Scheme, Host: base.Host, Path: "/llms.txt"}
	if directoryIndex.String() == rootIndex.String() {
		return []*url.URL{rootIndex}
	}
	return []*url.URL{directoryIndex, rootIndex}
}

func discoverVideoContractMarkdownLinks(content string, base *url.URL) []videoContractDocumentLink {
	links := make([]videoContractDocumentLink, 0)
	section := ""
	for _, line := range strings.Split(content, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "## ") {
			section = strings.TrimSpace(strings.TrimPrefix(trimmed, "## "))
		}
		for _, match := range videoContractMarkdownLinkPattern.FindAllStringSubmatch(line, -1) {
			resolved := resolveVideoContractDocumentLink(base, match[2])
			if resolved == nil {
				continue
			}
			links = append(links, videoContractDocumentLink{name: strings.TrimSpace(match[1]), context: section + " " + trimmed, url: resolved})
		}
	}
	return links
}

func discoverVideoContractHTMLLinks(data []byte, base *url.URL) []videoContractDocumentLink {
	document, err := html.Parse(bytes.NewReader(data))
	if err != nil {
		return nil
	}
	links := make([]videoContractDocumentLink, 0)
	var walk func(*html.Node)
	walk = func(node *html.Node) {
		if node.Type == html.ElementNode {
			href := ""
			labels := make([]string, 0, 3)
			for _, attribute := range node.Attr {
				switch strings.ToLower(attribute.Key) {
				case "href":
					if strings.EqualFold(node.Data, "a") {
						href = attribute.Val
					}
				case "spec-url", "data-spec-url":
					href = attribute.Val
				case "title", "aria-label":
					labels = append(labels, attribute.Val)
				}
			}
			if href != "" {
				labels = append(labels, videoContractHTMLNodeText(node))
			}
			if resolved := resolveVideoContractDocumentLink(base, href); resolved != nil && href != "" {
				label := strings.Join(strings.Fields(strings.Join(labels, " ")), " ")
				if label == "" && !strings.EqualFold(node.Data, "a") {
					label = "OpenAPI specification"
				}
				links = append(links, videoContractDocumentLink{name: label, context: label, url: resolved})
			}
		}
		for child := node.FirstChild; child != nil; child = child.NextSibling {
			walk(child)
		}
	}
	walk(document)
	for _, match := range videoContractOpenAPIReferencePattern.FindAllSubmatch(data, -1) {
		if resolved := resolveVideoContractDocumentLink(base, string(match[1])); resolved != nil {
			links = append(links, videoContractDocumentLink{name: "OpenAPI specification", context: "OpenAPI specification", url: resolved})
		}
	}
	return links
}

func videoContractHTMLNodeText(node *html.Node) string {
	var text strings.Builder
	var walk func(*html.Node)
	walk = func(current *html.Node) {
		if current.Type == html.ElementNode {
			switch strings.ToLower(current.Data) {
			case "script", "style", "noscript", "svg", "canvas":
				return
			}
		}
		if current.Type == html.TextNode {
			text.WriteString(current.Data)
			text.WriteByte(' ')
		}
		for child := current.FirstChild; child != nil; child = child.NextSibling {
			walk(child)
		}
	}
	walk(node)
	return strings.Join(strings.Fields(text.String()), " ")
}

func resolveVideoContractDocumentLink(base *url.URL, raw string) *url.URL {
	if base == nil {
		return nil
	}
	reference, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return nil
	}
	resolved := base.ResolveReference(reference)
	if resolved.Host == "" || resolved.User != nil || resolved.Scheme != "http" && resolved.Scheme != "https" || !sameHTTPOrigin(base, resolved) {
		return nil
	}
	resolved.Fragment = ""
	switch strings.ToLower(path.Ext(resolved.Path)) {
	case ".js", ".css", ".map", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".woff", ".woff2", ".ttf", ".mp3", ".mp4", ".zip", ".gz", ".tar", ".pdf":
		return nil
	}
	return resolved
}

func uniqueVideoContractDocumentLinks(links []videoContractDocumentLink, base *url.URL) []videoContractDocumentLink {
	seen := make(map[string]struct{}, len(links))
	unique := make([]videoContractDocumentLink, 0, len(links))
	for _, link := range links {
		if link.url == nil || !sameHTTPOrigin(base, link.url) {
			continue
		}
		key := link.url.String()
		if key == base.String() {
			continue
		}
		if _, exists := seen[key]; exists {
			continue
		}
		seen[key] = struct{}{}
		unique = append(unique, link)
	}
	return unique
}
