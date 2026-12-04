package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"

	"chatgpt2api/internal/model"
	"chatgpt2api/internal/storage"
	"chatgpt2api/internal/translation"
	"chatgpt2api/internal/util"

	"github.com/robfig/cron/v3"
)

var settingEnvKeys = map[string]string{
	"base_url":                       "IMAGE_BASE_URL",
	"app_title":                      "APP_TITLE",
	"project_name":                   "PROJECT_NAME",
	"site_icon_url":                  "SITE_ICON_URL",
	"relay_base_url":                 "API_BASE_URL",
	"relay_parameter_translation":    "RELAY_PARAMETER_TRANSLATION",
	"relay_text_group":               "RELAY_TEXT_GROUP",
	"relay_image_group":              "RELAY_IMAGE_GROUP",
	"relay_video_group":              "RELAY_VIDEO_GROUP",
	"relay_audio_group":              "RELAY_AUDIO_GROUP",
	"relay_database_url":             "DATABASE_URL",
	"relay_database_type":            "DATABASE_TYPE",
	"relay_database_driver":          "DATABASE_DRIVER",
	"relay_database_host":            "DATABASE_HOST",
	"relay_database_port":            "DATABASE_PORT",
	"relay_database_name":            "DATABASE_NAME",
	"relay_database_user":            "DATABASE_USER",
	"relay_database_password":        "DATABASE_PASSWORD",
	"proxy":                          "PROXY",
	"image_models":                   "IMAGE_MODELS",
	"image_model_definitions":        "IMAGE_MODEL_DEFINITIONS",
	"model_call_methods":             "MODEL_CALL_METHODS",
	"model_capabilities":             "MODEL_CAPABILITIES",
	"model_groups":                   "MODEL_GROUPS",
	"video_models":                   "VIDEO_MODELS",
	"text_models":                    "TEXT_MODELS",
	"audio_models":                   "AUDIO_MODELS",
	"chat_models":                    "CHAT_MODELS",
	"image_task_timeout_seconds":     "CREATION_TASK_TIMEOUT_SECONDS",
	"user_default_concurrent_limit":  "USER_DEFAULT_CONCURRENT_LIMIT",
	"user_default_rpm_limit":         "USER_DEFAULT_RPM_LIMIT",
	"allow_user_custom_relay_config": "ALLOW_USER_CUSTOM_RELAY_CONFIG",
	"image_retention_days":           "IMAGE_RETENTION_DAYS",
	"image_storage_limit_mb":         "IMAGE_STORAGE_LIMIT_MB",
	"storage":                        "OBJECT_STORAGE_SETTINGS",
	"log_retention_days":             "LOG_RETENTION_DAYS",
	"log_cleanup_schedule_enabled":   "LOG_CLEANUP_SCHEDULE_ENABLED",
	"log_cleanup_hour":               "LOG_CLEANUP_HOUR",
	"default_log_view":               "DEFAULT_LOG_VIEW",
	"log_levels":                     "LOG_LEVELS",
	"login_page_image_url":           "LOGIN_PAGE_IMAGE_URL",
	"login_page_image_mode":          "LOGIN_PAGE_IMAGE_MODE",
	"login_page_image_zoom":          "LOGIN_PAGE_IMAGE_ZOOM",
	"login_page_image_position_x":    "LOGIN_PAGE_IMAGE_POSITION_X",
	"login_page_image_position_y":    "LOGIN_PAGE_IMAGE_POSITION_Y",
	"prompt_sources":                 "PROMPT_SOURCES",
}

var (
	envKeyRE      = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	unquotedEnvRE = regexp.MustCompile(`^[A-Za-z0-9_./:@%+\-,]*$`)
)

const (
	defaultImageTaskTimeoutSeconds = 300
	minImageTaskTimeoutSeconds     = 30
	maxImageTaskTimeoutSeconds     = 3600
	defaultBaseURL                 = ""
	defaultRelayBaseURL            = "https://www.yunmian.tech"
	defaultAppTitle                = "云棉"
)

var (
	defaultImageModels = []string{util.ImageModelGPT, util.ImageModelGemini, util.ImageModelGrok}
	// Keep the built-in video catalog aligned with the reference workbench's
	// video market. Administrators can still replace this list through the
	// existing video_models setting; these values are only the empty-config
	// fallback used by the global model picker.
	defaultVideoModels = []string{
		"grok-imagine-video",
		"sora-2",
		"sora-2-pro",
		"grok-imagine-video-1.5",
		"grok-imagine-video-1-5-preview",
		"grok-imagine",
		"kling-v3",
		"kling-3-0-turbo",
		"minimax-h3",
		"minimax-h3-768p",
		"minimax-h3-768p-enhanced",
		"MiniMax-Hailuo-2.3",
		"doubao-seedance-2-5-260628",
		"grok-imagine/text-to-video",
		"grok-imagine/image-to-video",
		"minimax-h3/text-to-video",
		"minimax-h3/image-to-video",
		"minimax-h3/reference-to-video",
		"kling-2.6/text-to-video",
		"kling-2.6/image-to-video",
		"kling/v2-5-turbo-image-to-video-pro",
		"kling/v2-5-turbo-text-to-video-pro",
		"kling/ai-avatar-standard",
		"kling/ai-avatar-pro",
		"kling/v2-1-master-image-to-video",
		"kling/v2-1-master-text-to-video",
		"kling/v2-1-pro",
		"kling/v2-1-standard",
		"kling-2.6/motion-control",
		"kling-3.0/motion-control",
		"kling-3.0/video",
		"kling-3.0-omni/text-to-video",
		"kling-3.0-omni/image-to-video",
		"kling-3.0-omni/reference-to-video",
		"kling-3.0-omni/transformation",
		"kling/v3-turbo-text-to-video",
		"kling/v3-turbo-image-to-video",
		"bytedance/seedance-2",
		"bytedance/seedance-2-fast",
		"bytedance/seedance-2-mini",
		"bytedance/seedance-1.5-pro",
		"bytedance/v1-pro-fast-image-to-video",
		"bytedance/v1-pro-image-to-video",
		"bytedance/v1-pro-text-to-video",
		"bytedance/v1-lite-image-to-video",
		"bytedance/v1-lite-text-to-video",
		"hailuo/2-3-image-to-video-pro",
		"hailuo/2-3-image-to-video-standard",
		"hailuo/02-text-to-video-pro",
		"hailuo/02-image-to-video-pro",
		"hailuo/02-text-to-video-standard",
		"hailuo/02-image-to-video-standard",
		"wan/2-2-a14b-image-to-video-turbo",
		"wan/2-2-a14b-speech-to-video-turbo",
		"wan/2-2-a14b-text-to-video-turbo",
		"wan/2-2-animate-move",
		"wan/2-2-animate-replace",
		"wan/2-6-image-to-video",
		"wan/2-6-text-to-video",
		"wan/2-6-video-to-video",
		"wan/2-6-flash-image-to-video",
		"wan/2-6-flash-video-to-video",
		"wan/2-5-image-to-video",
		"wan/2-5-text-to-video",
		"wan/2-7-text-to-video",
		"wan/2-7-image-to-video",
		"wan/2-7-videoedit",
		"wan/2-7-r2v",
		"topaz/video-upscale",
		"infinitalk/from-audio",
		"happyhorse/text-to-video",
		"happyhorse/image-to-video",
		"happyhorse/reference-to-video",
		"happyhorse/video-edit",
		"happyhorse-1-1/text-to-video",
		"happyhorse-1-1/image-to-video",
		"happyhorse-1-1/reference-to-video",
		"gemini-omni-video",
	}
	defaultTextModels  = []string{util.ImageModelGPT55, util.ImageModelGPT54}
	defaultAudioModels = []string{"gpt-4o-mini-tts"}
	defaultChatModels  = []string{util.ImageModelGPT55, util.ImageModelGPT54}
)

type Store struct {
	mu             sync.RWMutex
	RootDir        string
	DataDir        string
	EnvFile        string
	data           map[string]any
	storageBackend storage.Backend
	frozenSettings bool
}

var requiredDataSubdirectories = []string{
	"images",
	"image_thumbnails",
	"image_metadata",
	"login_page_images",
	"site_icons",
}

func NewStore() (*Store, error) {
	root, err := resolveRootDir()
	if err != nil {
		return nil, err
	}

	envFile := filepath.Join(root, ".env")
	envFileValues, err := readEnvObject(envFile)
	if err != nil {
		return nil, fmt.Errorf("read environment file %q: %w", envFile, err)
	}
	processEnvValues := currentSettingEnvValues()
	s := &Store{
		RootDir: root,
		DataDir: filepath.Join(root, "data"),
		EnvFile: envFile,
		data:    map[string]any{},
	}
	if err := os.MkdirAll(s.DataDir, 0o750); err != nil {
		return nil, err
	}
	if err := initializeDataDirectories(s.DataDir); err != nil {
		return nil, err
	}
	if err := applyEnvDefaults(envFileValues); err != nil {
		return nil, err
	}
	s.data = settingsFromEnvValues(envFileValues)
	for key, value := range settingsFromEnvValues(processEnvValues) {
		s.data[key] = value
	}
	if _, err := decodeModelCallMethods(s.data["model_call_methods"]); err != nil {
		return nil, err
	}
	if _, err := decodeImageModelDefinitions(s.data["image_model_definitions"]); err != nil {
		return nil, err
	}
	return s, nil
}

func resolveRootDir() (string, error) {
	cwd, err := os.Getwd()
	if err != nil {
		return "", err
	}
	if configured := strings.TrimSpace(os.Getenv("ROOT_DIR")); configured != "" {
		return filepath.Abs(configured)
	}
	if root := findAncestorWithFile(cwd, ".env"); root != "" {
		return root, nil
	}
	if root := findAncestorWithProjectGoMod(cwd); root != "" {
		return root, nil
	}
	return filepath.Abs(cwd)
}

func findAncestorWithFile(start, name string) string {
	dir, err := filepath.Abs(start)
	if err != nil {
		return ""
	}
	for {
		info, statErr := os.Stat(filepath.Join(dir, name))
		if statErr == nil && !info.IsDir() {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return ""
		}
		dir = parent
	}
}

func findAncestorWithProjectGoMod(start string) string {
	dir, err := filepath.Abs(start)
	if err != nil {
		return ""
	}
	for {
		data, readErr := os.ReadFile(filepath.Join(dir, "go.mod"))
		if readErr == nil && strings.Contains(string(data), "module chatgpt2api") {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return ""
		}
		dir = parent
	}
}

func (s *Store) AdminUsername() string {
	value := strings.TrimSpace(os.Getenv("ADMIN_USERNAME"))
	if value == "" {
		return "admin"
	}
	return value
}

func (s *Store) AdminPassword() string {
	return os.Getenv("ADMIN_PASSWORD")
}

func (s *Store) ImageRetentionDays() int {
	value := intSetting(s.settingValue("image_retention_days", 30), 30)
	if value < 1 {
		return 1
	}
	if value > 3650 {
		return 3650
	}
	return value
}

func (s *Store) ImageStorageLimitMB() int {
	value := intSetting(s.settingValue("image_storage_limit_mb", 0), 0)
	if value < 0 {
		return 0
	}
	return value
}

func (s *Store) ImageStorageLimitBytes() int64 {
	mb := s.ImageStorageLimitMB()
	if mb <= 0 {
		return 0
	}
	const bytesPerMB int64 = 1024 * 1024
	if int64(mb) > math.MaxInt64/bytesPerMB {
		return math.MaxInt64
	}
	return int64(mb) * bytesPerMB
}

func (s *Store) StorageSettings() model.StorageSetting {
	return normalizeStorageSetting(s.settingValue("storage", nil))
}

func (s *Store) UpdateStorageProviderCapacity(expected model.StorageProvider, expectedLimitBytes, capacityBytes int64, checkedAt string, exceeded bool) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	setting := normalizeStorageSetting(s.settingValueFromData(s.data, "storage", nil))
	if setting.CapacityLimitBytes != expectedLimitBytes {
		return false, nil
	}
	providerIndex := -1
	for index := range setting.Providers {
		if setting.Providers[index].ID != expected.ID {
			continue
		}
		if providerIndex >= 0 {
			return false, nil
		}
		providerIndex = index
	}
	if providerIndex < 0 {
		return false, nil
	}
	current := &setting.Providers[providerIndex]
	if storageProviderMeasurementFingerprint(*current) != storageProviderMeasurementFingerprint(expected) {
		return false, nil
	}

	current.CapacityBytes = capacityBytes
	current.CapacityCheckedAt = checkedAt
	current.CapacityExceeded = exceeded
	if exceeded {
		current.Enabled = false
	}
	next := util.CopyMap(s.data)
	next["storage"] = setting
	if err := s.validateSettingsUpdateLocked(next); err != nil {
		return false, err
	}
	previous := s.data
	s.data = next
	if err := s.saveLocked(); err != nil {
		s.data = previous
		return false, err
	}
	return true, nil
}

func storageProviderMeasurementFingerprint(provider model.StorageProvider) string {
	parts := []string{provider.Type, provider.Endpoint, provider.PathPrefix, strconv.FormatBool(provider.Enabled)}
	if provider.Type == model.StorageProviderTypeS3 {
		parts = append(parts, provider.Region, provider.Bucket, provider.AccessKeyID, provider.SecretAccessKey)
	} else {
		parts = append(parts, provider.Username, provider.Password)
	}
	return util.SHA256Hex(strings.Join(parts, "\x00"))
}

func (s *Store) LogRetentionDays() int {
	value := intSetting(s.settingValue("log_retention_days", 7), 7)
	if value < 1 {
		return 1
	}
	if value > 3650 {
		return 3650
	}
	return value
}

func (s *Store) LogCleanupScheduleEnabled() bool {
	return util.ToBool(s.settingValue("log_cleanup_schedule_enabled", false))
}

func (s *Store) LogCleanupHour() int {
	value := intSetting(s.settingValue("log_cleanup_hour", 3), 3)
	if value < 0 || value > 23 {
		return 3
	}
	return value
}

func (s *Store) DefaultLogView() string {
	return normalizeDefaultLogView(s.settingValue("default_log_view", "meaningful"))
}

func (s *Store) ImageTaskTimeoutSeconds() int {
	return normalizeImageTaskTimeoutSeconds(s.settingValue("image_task_timeout_seconds", defaultImageTaskTimeoutSeconds))
}

func (s *Store) UserDefaultConcurrentLimit() int {
	value := intSetting(s.settingValue("user_default_concurrent_limit", 0), 0)
	if value < 0 {
		return 0
	}
	return value
}

func (s *Store) UserDefaultRPMLimit() int {
	value := intSetting(s.settingValue("user_default_rpm_limit", 0), 0)
	if value < 0 {
		return 0
	}
	return value
}

func (s *Store) AllowUserCustomRelayConfig() bool {
	return util.ToBool(s.settingValue("allow_user_custom_relay_config", false))
}

func (s *Store) BaseURL() string {
	return strings.TrimRight(strings.TrimSpace(fmt.Sprint(s.settingValue("base_url", defaultBaseURL))), "/")
}

func (s *Store) AppTitle() string {
	value := strings.TrimSpace(fmt.Sprint(s.settingValue("app_title", defaultAppTitle)))
	if value == "" {
		return defaultAppTitle
	}
	return value
}

func (s *Store) ProjectName() string {
	value := strings.TrimSpace(fmt.Sprint(s.settingValue("project_name", s.AppTitle())))
	if value == "" {
		return s.AppTitle()
	}
	return value
}

func (s *Store) RelayParameterTranslation() string {
	return strings.TrimSpace(util.Clean(s.settingValue("relay_parameter_translation", "")))
}

func (s *Store) RelayBaseURL() string {
	return strings.TrimRight(strings.TrimSpace(fmt.Sprint(s.settingValue("relay_base_url", defaultRelayBaseURL))), "/")
}

// RelayCreationGroups contains only explicitly configured category mappings.
// Both providers use group names here; the Sub2API client resolves their IDs.
func (s *Store) RelayCreationGroups() map[string][]string {
	groups := make(map[string][]string)
	for _, kind := range []string{"text", "image", "video", "audio"} {
		if selected := normalizeRelayCreationGroups(s.settingValue("relay_"+kind+"_group", "")); len(selected) > 0 {
			groups[kind] = selected
		}
	}
	return groups
}

func normalizeRelayCreationGroups(value any) []string {
	var values []string
	switch typed := value.(type) {
	case []string:
		values = typed
	case []any:
		for _, item := range typed {
			values = append(values, util.Clean(item))
		}
	case string:
		if json.Unmarshal([]byte(typed), &values) != nil {
			values = []string{typed}
		}
	}
	result := []string{}
	seen := map[string]bool{}
	for _, value := range values {
		group := strings.TrimSpace(value)
		if group != "" && group != "<nil>" && !seen[group] {
			seen[group] = true
			result = append(result, group)
		}
	}
	return result
}

func (s *Store) RelayDatabaseURL() string {
	return strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_url", "")))
}

func (s *Store) RelayDatabaseType() string {
	value := strings.ToLower(strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_type", "newapi"))))
	if value == "" {
		return "newapi"
	}
	return value
}

func (s *Store) RelayDatabaseDriver() string {
	value := strings.ToLower(strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_driver", "postgres"))))
	if value == "pgsql" {
		value = "postgres"
	}
	if value != "sqlite" && value != "postgres" && value != "mysql" {
		return "postgres"
	}
	return value
}

func (s *Store) RelayDatabaseConnectionURL() string {
	driver := s.RelayDatabaseDriver()
	host := strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_host", "")))
	port := strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_port", "")))
	name := strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_name", "")))
	user := strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_user", "")))
	password := s.relayDatabasePassword()
	return buildRelayDatabaseConnectionURL(driver, host, port, name, user, password, s.RelayDatabaseURL())
}

func (s *Store) RelayDatabaseConnectionURLWithUpdate(update map[string]any) string {
	driver := s.RelayDatabaseDriver()
	host := strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_host", "")))
	port := strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_port", "")))
	name := strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_name", "")))
	user := strings.TrimSpace(fmt.Sprint(s.settingValue("relay_database_user", "")))
	password := s.relayDatabasePassword()
	if value, ok := update["relay_database_driver"]; ok {
		driver = strings.ToLower(strings.TrimSpace(fmt.Sprint(value)))
	}
	if value, ok := update["relay_database_host"]; ok {
		host = strings.TrimSpace(fmt.Sprint(value))
	}
	if value, ok := update["relay_database_port"]; ok {
		port = strings.TrimSpace(fmt.Sprint(value))
	}
	if value, ok := update["relay_database_name"]; ok {
		name = strings.TrimSpace(fmt.Sprint(value))
	}
	if value, ok := update["relay_database_user"]; ok {
		user = strings.TrimSpace(fmt.Sprint(value))
	}
	if value, ok := update["relay_database_password"]; ok {
		password = fmt.Sprint(value)
	}
	fallback := s.RelayDatabaseURL()
	if value, ok := update["relay_database_url"]; ok {
		fallback = strings.TrimSpace(fmt.Sprint(value))
	}
	return buildRelayDatabaseConnectionURL(driver, host, port, name, user, password, fallback)
}

func (s *Store) relayDatabasePassword() string {
	if password := fmt.Sprint(s.settingValue("relay_database_password", "")); password != "" {
		return password
	}
	databaseURL, err := url.Parse(s.RelayDatabaseURL())
	if err != nil || databaseURL.User == nil {
		return ""
	}
	password, _ := databaseURL.User.Password()
	return password
}

func buildRelayDatabaseConnectionURL(driver, host, port, name, user, password, fallback string) string {
	if driver == "pgsql" {
		driver = "postgres"
	}
	if driver == "sqlite" {
		if name != "" {
			return "sqlite:////" + strings.TrimLeft(name, "/")
		}
		return fallback
	}
	if host == "" || name == "" || user == "" {
		return fallback
	}
	if port == "" {
		if driver == "mysql" {
			port = "3306"
		} else {
			port = "5432"
		}
	}
	scheme := "postgresql"
	if driver == "mysql" {
		scheme = "mysql"
	}
	credentials := url.User(user)
	if password != "" {
		credentials = url.UserPassword(user, password)
	}
	connection := &url.URL{Scheme: scheme, User: credentials, Host: net.JoinHostPort(host, port), Path: "/" + name}
	if driver == "postgres" {
		connection.RawQuery = "sslmode=disable"
	}
	return connection.String()
}

func (s *Store) Proxy() string {
	return strings.TrimSpace(fmt.Sprint(s.settingValue("proxy", "")))
}

func (s *Store) LogLevels() []string {
	raw := s.settingValue("log_levels", "")
	var parts []string
	switch v := raw.(type) {
	case []string:
		parts = v
	case []any:
		for _, item := range v {
			parts = append(parts, fmt.Sprint(item))
		}
	default:
		parts = strings.Split(fmt.Sprint(raw), ",")
	}
	allowed := map[string]struct{}{"debug": {}, "info": {}, "warning": {}, "error": {}}
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		level := strings.ToLower(strings.TrimSpace(part))
		if _, ok := allowed[level]; ok {
			out = append(out, level)
		}
	}
	return out
}

func (s *Store) ImagesDir() string {
	return filepath.Join(s.DataDir, "images")
}

func (s *Store) ImageThumbnailsDir() string {
	return filepath.Join(s.DataDir, "image_thumbnails")
}

func (s *Store) ImageMetadataDir() string {
	return filepath.Join(s.DataDir, "image_metadata")
}

func (s *Store) LoginPageImagesDir() string {
	return filepath.Join(s.DataDir, "login_page_images")
}

func (s *Store) SiteIconsDir() string {
	return filepath.Join(s.DataDir, "site_icons")
}

func (s *Store) SiteIconURL() string {
	return strings.TrimSpace(fmt.Sprint(s.settingValue("site_icon_url", "")))
}

func (s *Store) LoginPageImageURL() string {
	return strings.TrimSpace(fmt.Sprint(s.settingValue("login_page_image_url", "")))
}

func (s *Store) LoginPageImageMode() string {
	return normalizeLoginPageImageMode(s.settingValue("login_page_image_mode", "contain"))
}

func (s *Store) LoginPageImageZoom() float64 {
	return clampFloat(floatSetting(s.settingValue("login_page_image_zoom", 1), 1), 1, 3)
}

func (s *Store) LoginPageImagePositionX() float64 {
	return clampFloat(floatSetting(s.settingValue("login_page_image_position_x", 50), 50), 0, 100)
}

func (s *Store) LoginPageImagePositionY() float64 {
	return clampFloat(floatSetting(s.settingValue("login_page_image_position_y", 50), 50), 0, 100)
}

func (s *Store) ImageModels() []string {
	return normalizeModelList(s.settingValue("image_models", defaultImageModels), defaultImageModels)
}

func (s *Store) ModelCapabilities() map[string]string {
	return normalizeModelCapabilities(s.settingValue("model_capabilities", nil))
}

type ModelGroups struct {
	Overrides map[string]string `json:"overrides"`
	Order     []string          `json:"order"`
	Icons     map[string]string `json:"icons,omitempty"`
}

func normalizeModelGroups(value any) ModelGroups {
	result := ModelGroups{Overrides: map[string]string{}, Order: []string{}}
	var data []byte
	if raw, ok := value.(string); ok {
		data = []byte(raw)
	} else {
		data, _ = json.Marshal(value)
	}
	var input ModelGroups
	if json.Unmarshal(data, &input) != nil {
		return result
	}
	for model, group := range input.Overrides {
		model, group = strings.TrimSpace(model), strings.TrimSpace(group)
		if model != "" && group != "" && len(model) <= 256 && len(group) <= 128 {
			result.Overrides[model] = group
		}
	}
	for group, icon := range input.Icons {
		group = strings.TrimSpace(group)
		if group == "" || len(group) > 128 {
			continue
		}
		switch icon {
		case "none", "openai", "anthropic", "google", "xai", "deepseek", "alibaba", "bytedance", "minimax", "kling", "moonshot", "zhipu", "tencent", "runway", "luma", "stability", "flux", "agnes":
			if result.Icons == nil {
				result.Icons = map[string]string{}
			}
			result.Icons[group] = icon
		}
	}
	seen := map[string]bool{}
	for _, group := range input.Order {
		group = strings.TrimSpace(group)
		if group != "" && len(group) <= 128 && !seen[group] {
			result.Order = append(result.Order, group)
			seen[group] = true
		}
	}
	return result
}

func (s *Store) ModelGroups() ModelGroups {
	return normalizeModelGroups(s.settingValue("model_groups", nil))
}

func (s *Store) VideoModels() []string {
	return normalizeModelList(s.settingValue("video_models", defaultVideoModels), defaultVideoModels)
}

func (s *Store) TextModels() []string {
	return normalizeModelList(s.settingValue("text_models", defaultTextModels), defaultTextModels)
}

func (s *Store) AudioModels() []string {
	return normalizeModelList(s.settingValue("audio_models", defaultAudioModels), defaultAudioModels)
}

func (s *Store) ChatModels() []string {
	return normalizeModelList(s.settingValue("chat_models", defaultChatModels), defaultChatModels)
}

func (s *Store) DefaultImageModel() string {
	return firstString(s.ImageModels(), "")
}

func (s *Store) DefaultTextModel() string {
	return firstString(s.TextModels(), "")
}

func (s *Store) DefaultAudioModel() string {
	return firstString(s.AudioModels(), "")
}

func (s *Store) DefaultChatModel() string {
	return firstString(s.ChatModels(), "")
}

func (s *Store) Get() map[string]any {
	s.mu.RLock()
	snapshotData := util.CopyMap(s.data)
	for key, envKey := range settingEnvKeys {
		if _, exists := snapshotData[key]; exists {
			continue
		}
		if value, exists := os.LookupEnv(envKey); exists {
			snapshotData[key] = value
		}
	}
	s.mu.RUnlock()
	snapshot := &Store{data: snapshotData, frozenSettings: true}
	data := util.CopyMap(snapshotData)
	delete(data, "image_concurrent_limit")
	delete(data, "chat_models")
	delete(data, "default_chat_model")
	data["image_task_timeout_seconds"] = snapshot.ImageTaskTimeoutSeconds()
	data["image_models"] = snapshot.ImageModels()
	data["image_model_definitions"] = snapshot.ImageModelDefinitions()
	data["model_call_methods"] = snapshot.ModelCallMethods()
	data["model_capabilities"] = snapshot.ModelCapabilities()
	data["model_groups"] = snapshot.ModelGroups()
	data["video_models"] = snapshot.VideoModels()
	data["text_models"] = snapshot.TextModels()
	data["audio_models"] = snapshot.AudioModels()
	data["default_image_model"] = snapshot.DefaultImageModel()
	data["default_text_model"] = snapshot.DefaultTextModel()
	data["default_audio_model"] = snapshot.DefaultAudioModel()
	data["user_default_concurrent_limit"] = snapshot.UserDefaultConcurrentLimit()
	data["user_default_rpm_limit"] = snapshot.UserDefaultRPMLimit()
	data["allow_user_custom_relay_config"] = snapshot.AllowUserCustomRelayConfig()
	data["image_retention_days"] = snapshot.ImageRetentionDays()
	data["image_storage_limit_mb"] = snapshot.ImageStorageLimitMB()
	storageSetting := snapshot.StorageSettings()
	storageSetting.Providers = append([]model.StorageProvider(nil), storageSetting.Providers...)
	for index := range storageSetting.Providers {
		storageSetting.Providers[index].SecretAccessKey = ""
		storageSetting.Providers[index].Password = ""
	}
	data["storage"] = storageSetting
	data["log_retention_days"] = snapshot.LogRetentionDays()
	data["log_cleanup_schedule_enabled"] = snapshot.LogCleanupScheduleEnabled()
	data["log_cleanup_hour"] = snapshot.LogCleanupHour()
	data["default_log_view"] = snapshot.DefaultLogView()
	data["log_levels"] = snapshot.LogLevels()
	data["proxy"] = snapshot.Proxy()
	data["base_url"] = snapshot.BaseURL()
	data["app_title"] = snapshot.AppTitle()
	data["project_name"] = snapshot.ProjectName()
	data["site_icon_url"] = snapshot.SiteIconURL()
	data["relay_base_url"] = snapshot.RelayBaseURL()
	data["relay_parameter_translation"] = snapshot.RelayParameterTranslation()
	data["relay_database_type"] = snapshot.RelayDatabaseType()
	for _, kind := range []string{"text", "image", "video", "audio"} {
		key := "relay_" + kind + "_group"
		data[key] = normalizeRelayCreationGroups(snapshot.data[key])
	}
	driver, host, port, name, user := relayDatabasePublicFields(snapshot.RelayDatabaseConnectionURL(), snapshot.RelayDatabaseDriver())
	data["relay_database_driver"] = driver
	data["relay_database_host"] = host
	data["relay_database_port"] = port
	data["relay_database_name"] = name
	data["relay_database_user"] = user
	delete(data, "relay_database_url")
	delete(data, "relay_database_password")
	data["relay_database_configured"] = snapshot.RelayDatabaseConnectionURL() != ""
	data["relay_database_password_configured"] = snapshot.relayDatabasePassword() != ""
	data["login_page_image_url"] = snapshot.LoginPageImageURL()
	data["login_page_image_mode"] = snapshot.LoginPageImageMode()
	data["login_page_image_zoom"] = snapshot.LoginPageImageZoom()
	data["login_page_image_position_x"] = snapshot.LoginPageImagePositionX()
	data["login_page_image_position_y"] = snapshot.LoginPageImagePositionY()
	if value, ok := data["prompt_sources"]; ok {
		data["prompt_sources"] = normalizePromptSourcesValue(value)
	}
	return data
}

func relayDatabasePublicFields(databaseURL, fallbackDriver string) (driver, host, port, name, user string) {
	driver = fallbackDriver
	parsed, err := url.Parse(strings.TrimSpace(databaseURL))
	if err != nil {
		return driver, "", "", "", ""
	}
	switch strings.ToLower(parsed.Scheme) {
	case "sqlite":
		driver = "sqlite"
		name = "/" + strings.TrimLeft(parsed.Path, "/")
		return driver, "", "", name, ""
	case "mysql":
		driver = "mysql"
	case "postgres", "postgresql":
		driver = "postgres"
	}
	host = parsed.Hostname()
	port = parsed.Port()
	name = strings.TrimPrefix(parsed.Path, "/")
	if parsed.User != nil {
		user = parsed.User.Username()
	}
	return driver, host, port, name, user
}

func (s *Store) Update(data map[string]any) (map[string]any, error) {
	s.mu.Lock()
	next := util.CopyMap(s.data)
	for key, value := range data {
		if _, configurable := settingEnvKeys[key]; !configurable {
			continue
		}
		next[key] = value
	}
	delete(next, "image_concurrent_limit")
	for _, kind := range []string{"text", "image", "video", "audio"} {
		key := "relay_" + kind + "_group"
		if value, exists := next[key]; exists {
			next[key] = normalizeRelayCreationGroups(value)
		}
	}
	if value, ok := next["login_page_image_mode"]; ok {
		next["login_page_image_mode"] = normalizeLoginPageImageMode(value)
	}
	if value, ok := next["image_task_timeout_seconds"]; ok {
		next["image_task_timeout_seconds"] = normalizeImageTaskTimeoutSeconds(value)
	}
	if value, ok := next["image_storage_limit_mb"]; ok {
		next["image_storage_limit_mb"] = normalizeNonNegativeInt(value)
	}
	if value, ok := next["image_retention_days"]; ok {
		next["image_retention_days"] = normalizeImageRetentionDays(value)
	}
	if value, ok := next["log_cleanup_schedule_enabled"]; ok {
		next["log_cleanup_schedule_enabled"] = util.ToBool(value)
	}
	if value, ok := next["log_cleanup_hour"]; ok {
		next["log_cleanup_hour"] = normalizeHour(value, 3)
	}
	if value, ok := next["storage"]; ok {
		incoming := normalizeStorageSetting(value)
		saved := normalizeStorageSetting(s.data["storage"])
		keepStorageProviderSecrets(&incoming, saved)
		next["storage"] = incoming
	}
	if value, ok := next["image_models"]; ok {
		next["image_models"] = normalizeModelList(value, defaultImageModels)
	}
	if value, ok := next["model_capabilities"]; ok {
		next["model_capabilities"] = normalizeModelCapabilities(value)
	}
	if value, ok := next["model_groups"]; ok {
		next["model_groups"] = normalizeModelGroups(value)
	}
	if value, ok := next["video_models"]; ok {
		next["video_models"] = normalizeModelList(value, defaultVideoModels)
	}
	if value, ok := next["text_models"]; ok {
		next["text_models"] = normalizeModelList(value, defaultTextModels)
	}
	if value, ok := next["audio_models"]; ok {
		next["audio_models"] = normalizeModelList(value, defaultAudioModels)
	}
	if value, ok := next["chat_models"]; ok {
		next["chat_models"] = normalizeModelList(value, defaultChatModels)
	}
	if value, ok := next["relay_database_url"]; ok {
		next["relay_database_url"] = strings.TrimSpace(fmt.Sprint(value))
	}
	if value, ok := next["relay_database_type"]; ok {
		next["relay_database_type"] = strings.ToLower(strings.TrimSpace(fmt.Sprint(value)))
	}
	if value, ok := next["relay_database_driver"]; ok {
		driver := strings.ToLower(strings.TrimSpace(fmt.Sprint(value)))
		if driver == "pgsql" {
			driver = "postgres"
		}
		next["relay_database_driver"] = driver
	}
	for _, key := range []string{"relay_database_host", "relay_database_port", "relay_database_name", "relay_database_user"} {
		if value, ok := next[key]; ok {
			next[key] = strings.TrimSpace(fmt.Sprint(value))
		}
	}
	if value, ok := next["relay_database_password"]; ok {
		next["relay_database_password"] = fmt.Sprint(value)
	}
	if value, ok := next["prompt_sources"]; ok {
		next["prompt_sources"] = normalizePromptSourcesValue(value)
	}
	delete(next, "default_chat_model")
	if value, ok := next["app_title"]; ok {
		next["app_title"] = strings.TrimSpace(fmt.Sprint(value))
	}
	if value, ok := next["project_name"]; ok {
		next["project_name"] = strings.TrimSpace(fmt.Sprint(value))
	}
	if err := s.validateSettingsUpdateLocked(next); err != nil {
		s.mu.Unlock()
		return nil, err
	}
	previous := s.data
	s.data = next
	err := s.saveLocked()
	if err != nil {
		s.data = previous
	}
	s.mu.Unlock()
	if err != nil {
		return nil, err
	}
	return s.Get(), nil
}

func normalizeImageRetentionDays(value any) int {
	parsed := intSetting(value, 30)
	if parsed < 1 {
		return 1
	}
	if parsed > 3650 {
		return 3650
	}
	return parsed
}

func (s *Store) StorageBackend() (storage.Backend, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.storageBackend != nil {
		return s.storageBackend, nil
	}
	backend, err := storage.NewBackendFromEnv(s.DataDir)
	if err != nil {
		return nil, err
	}
	s.storageBackend = backend
	return backend, nil
}

func (s *Store) settingValue(key string, fallback any) any {
	s.mu.RLock()
	if value, ok := s.data[key]; ok {
		s.mu.RUnlock()
		return value
	}
	s.mu.RUnlock()
	if !s.frozenSettings {
		if value, ok := os.LookupEnv(settingEnvKeys[key]); ok {
			return value
		}
	}
	return fallback
}

func (s *Store) settingValueFromData(data map[string]any, key string, fallback any) any {
	if data != nil {
		if value, ok := data[key]; ok {
			return value
		}
	}
	if value, ok := os.LookupEnv(settingEnvKeys[key]); ok {
		return value
	}
	return fallback
}

func (s *Store) validateSettingsUpdateLocked(data map[string]any) error {
	if _, err := translation.Models(util.Clean(s.settingValueFromData(data, "relay_parameter_translation", ""))); err != nil {
		return err
	}
	if _, err := decodeModelCallMethods(s.settingValueFromData(data, "model_call_methods", nil)); err != nil {
		return err
	}
	if _, err := decodeImageModelDefinitions(s.settingValueFromData(data, "image_model_definitions", nil)); err != nil {
		return err
	}
	imageBaseURL := strings.TrimSpace(fmt.Sprint(util.ValueOr(data["base_url"], defaultBaseURL)))
	if imageBaseURL != "" {
		if err := validateAbsoluteHTTPURL(imageBaseURL); err != nil {
			return errors.New("image base URL must be an absolute http(s) URL")
		}
	}
	proxy := strings.TrimSpace(fmt.Sprint(s.settingValueFromData(data, "proxy", "")))
	if proxy != "" {
		if err := validateProxyURL(proxy); err != nil {
			return err
		}
	}
	relayBaseURL := strings.TrimSpace(fmt.Sprint(util.ValueOr(data["relay_base_url"], defaultRelayBaseURL)))
	if relayBaseURL == "" {
		return errors.New("baseurl is required")
	}
	if err := validateAbsoluteHTTPURL(relayBaseURL); err != nil {
		return errors.New("baseurl must be an absolute http(s) URL")
	}
	relayDatabaseType := strings.ToLower(strings.TrimSpace(fmt.Sprint(s.settingValueFromData(data, "relay_database_type", "newapi"))))
	if relayDatabaseType != "newapi" && relayDatabaseType != "sub2api" {
		return errors.New("relay database type must be newapi or sub2api")
	}
	relayDatabaseDriver := strings.ToLower(strings.TrimSpace(fmt.Sprint(s.settingValueFromData(data, "relay_database_driver", "postgres"))))
	if relayDatabaseDriver == "pgsql" {
		relayDatabaseDriver = "postgres"
	}
	if relayDatabaseDriver != "sqlite" && relayDatabaseDriver != "postgres" && relayDatabaseDriver != "mysql" {
		return errors.New("relay database driver must be sqlite, postgres, or mysql")
	}
	relayDatabaseURL := strings.TrimSpace(fmt.Sprint(s.settingValueFromData(data, "relay_database_url", "")))
	if relayDatabaseURL != "" {
		if _, _, err := storage.ParseDatabaseURL(relayDatabaseURL); err != nil {
			return fmt.Errorf("relay database URL is invalid: %w", err)
		}
	}
	if err := validateStorageSetting(normalizeStorageSetting(data["storage"])); err != nil {
		return err
	}
	return nil
}

func validateProxyURL(value string) error {
	parsed, err := url.Parse(strings.TrimSpace(value))
	if err != nil || parsed.Host == "" {
		return errors.New("proxy must be an absolute http(s) or socks5 URL")
	}
	switch parsed.Scheme {
	case "http", "https", "socks5", "socks5h":
		return nil
	default:
		return errors.New("proxy must use http, https, socks5, or socks5h")
	}
}

func validateWebDAVEndpoint(value string) error {
	parsed, err := url.Parse(strings.TrimSpace(value))
	if err != nil || parsed.Host == "" || parsed.Scheme != "http" && parsed.Scheme != "https" {
		return errors.New("WebDAV endpoint must be a valid http(s) URL")
	}
	if parsed.User != nil || parsed.Fragment != "" {
		return errors.New("WebDAV endpoint must not contain credentials or a fragment")
	}
	return nil
}

func validateS3Endpoint(value string) error {
	value = strings.TrimSpace(value)
	if !strings.Contains(value, "://") {
		value = "https://" + value
	}
	parsed, err := url.Parse(value)
	if err != nil || parsed.Host == "" {
		return errors.New("S3 endpoint must be a valid http(s) URL")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return errors.New("S3 endpoint must use http or https")
	}
	if parsed.User != nil || parsed.Path != "" && parsed.Path != "/" || parsed.RawQuery != "" || parsed.Fragment != "" {
		return errors.New("S3 endpoint must not contain user info, a path, query, or fragment")
	}
	return nil
}

func normalizeDefaultLogView(value any) string {
	switch strings.ToLower(strings.TrimSpace(fmt.Sprint(value))) {
	case "all", "meaningful", "business":
		return strings.ToLower(strings.TrimSpace(fmt.Sprint(value)))
	default:
		return "meaningful"
	}
}

func validateAbsoluteHTTPURL(value string) error {
	parsed, err := url.Parse(strings.TrimSpace(value))
	if err != nil {
		return err
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return errors.New("scheme must be http or https")
	}
	if parsed.Host == "" {
		return errors.New("host is required")
	}
	return nil
}

func (s *Store) saveLocked() error {
	updates := map[string]string{}
	keys := make([]string, 0, len(settingEnvKeys))
	for key := range settingEnvKeys {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		if value, ok := s.data[key]; ok {
			updates[settingEnvKeys[key]] = stringifySettingEnvValue(key, value)
		}
	}
	if err := validateEnvUpdates(updates); err != nil {
		return err
	}
	if err := writeEnvUpdates(s.EnvFile, updates); err != nil {
		return err
	}
	for key, value := range updates {
		if key == settingEnvKeys["relay_database_url"] || key == settingEnvKeys["relay_database_type"] {
			continue
		}
		if err := os.Setenv(key, value); err != nil {
			return fmt.Errorf("set environment value %q: %w", key, err)
		}
	}
	return nil
}

func initializeDataDirectories(dataDir string) error {
	for _, name := range requiredDataSubdirectories {
		path := filepath.Join(dataDir, name)
		if err := os.MkdirAll(path, 0o750); err != nil {
			return fmt.Errorf("initialize data directory %q: %w", path, err)
		}
	}
	return nil
}

func validateEnvUpdates(updates map[string]string) error {
	for key, value := range updates {
		if strings.ContainsRune(value, '\x00') {
			return fmt.Errorf("environment value %q contains a null byte", key)
		}
	}
	return nil
}

func applyEnvDefaults(values map[string]string) error {
	for key, value := range values {
		if _, ok := os.LookupEnv(key); !ok {
			if err := os.Setenv(key, value); err != nil {
				return fmt.Errorf("set environment value %q: %w", key, err)
			}
		}
	}
	return nil
}

func settingsFromEnvValues(values map[string]string) map[string]any {
	settings := map[string]any{}
	for settingKey, envKey := range settingEnvKeys {
		if value, ok := values[envKey]; ok {
			if settingKey == "prompt_sources" {
				settings[settingKey] = normalizePromptSourcesValue(value)
			} else if settingKey == "storage" {
				settings[settingKey] = normalizeStorageSetting(value)
			} else {
				settings[settingKey] = value
			}
		}
	}
	return settings
}

func currentSettingEnvValues() map[string]string {
	values := map[string]string{}
	for _, envKey := range settingEnvKeys {
		if value, ok := os.LookupEnv(envKey); ok {
			values[envKey] = value
		}
	}
	return values
}

func intSetting(value any, fallback int) int {
	switch v := value.(type) {
	case int:
		return v
	case int8:
		return int(v)
	case int16:
		return int(v)
	case int32:
		return intSettingFromSigned(int64(v))
	case int64:
		return intSettingFromSigned(v)
	case uint:
		return intSettingFromUnsigned(uint64(v))
	case uint8:
		return int(v)
	case uint16:
		return int(v)
	case uint32:
		return intSettingFromUnsigned(uint64(v))
	case uint64:
		return intSettingFromUnsigned(v)
	case float32:
		return intSettingFromFloat(float64(v), fallback)
	case float64:
		return intSettingFromFloat(v, fallback)
	case json.Number:
		if n, err := v.Int64(); err == nil {
			return intSettingFromSigned(n)
		}
		if f, err := v.Float64(); err == nil {
			return intSettingFromFloat(f, fallback)
		}
	case string:
		n, err := strconv.Atoi(strings.TrimSpace(v))
		if err == nil || errors.Is(err, strconv.ErrRange) {
			return n
		}
	}
	return fallback
}

func intSettingFromSigned(value int64) int {
	maxInt := int64(^uint(0) >> 1)
	minInt := -maxInt - 1
	if value > maxInt {
		return int(maxInt)
	}
	if value < minInt {
		return int(minInt)
	}
	return int(value)
}

func intSettingFromUnsigned(value uint64) int {
	maxInt := uint64(^uint(0) >> 1)
	if value > maxInt {
		return int(maxInt)
	}
	return int(value)
}

func intSettingFromFloat(value float64, fallback int) int {
	if math.IsNaN(value) || math.IsInf(value, 0) {
		return fallback
	}
	limit := math.Ldexp(1, strconv.IntSize-1)
	if value >= limit {
		return int(^uint(0) >> 1)
	}
	if value <= -limit {
		return -int(^uint(0)>>1) - 1
	}
	return int(value)
}

func floatSetting(value any, fallback float64) float64 {
	var parsed float64
	ok := true
	switch v := value.(type) {
	case float64:
		parsed = v
	case float32:
		parsed = float64(v)
	case int:
		parsed = float64(v)
	case int64:
		parsed = float64(v)
	case json.Number:
		n, err := v.Float64()
		parsed, ok = n, err == nil
	case string:
		n, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
		parsed, ok = n, err == nil
	default:
		ok = false
	}
	if !ok || math.IsNaN(parsed) || math.IsInf(parsed, 0) {
		return fallback
	}
	return parsed
}

func normalizeLoginPageImageMode(value any) string {
	mode := strings.ToLower(strings.TrimSpace(fmt.Sprint(value)))
	switch mode {
	case "cover", "contain", "fill":
		return mode
	default:
		return "contain"
	}
}

func normalizeImageTaskTimeoutSeconds(value any) int {
	seconds := intSetting(value, defaultImageTaskTimeoutSeconds)
	if seconds < minImageTaskTimeoutSeconds {
		return minImageTaskTimeoutSeconds
	}
	if seconds > maxImageTaskTimeoutSeconds {
		return maxImageTaskTimeoutSeconds
	}
	return seconds
}

func normalizeNonNegativeInt(value any) int {
	n := intSetting(value, 0)
	if n < 0 {
		return 0
	}
	return n
}

func normalizeHour(value any, fallback int) int {
	hour := intSetting(value, fallback)
	if hour < 0 || hour > 23 {
		return fallback
	}
	return hour
}

func normalizeModelList(value any, fallback []string) []string {
	items := make([]string, 0)
	explicit := true
	switch v := value.(type) {
	case []string:
		items = append(items, v...)
	case []any:
		for _, item := range v {
			items = append(items, fmt.Sprint(item))
		}
	case string:
		items = append(items, strings.Split(v, ",")...)
	default:
		explicit = false
		items = append(items, strings.Split(fmt.Sprint(util.ValueOr(value, "")), ",")...)
	}
	seen := map[string]struct{}{}
	out := make([]string, 0, len(items))
	for _, item := range items {
		model := strings.TrimSpace(item)
		if model == "" {
			continue
		}
		if _, ok := seen[model]; ok {
			continue
		}
		seen[model] = struct{}{}
		out = append(out, model)
	}
	if len(out) == 0 {
		if explicit {
			return []string{}
		}
		return append([]string(nil), fallback...)
	}
	return out
}

func normalizeModelCapabilities(value any) map[string]string {
	result := map[string]string{}
	var source map[string]any
	switch typed := value.(type) {
	case map[string]any:
		source = typed
	case map[string]string:
		source = map[string]any{}
		for model, capability := range typed {
			source[model] = capability
		}
	case string:
		_ = json.Unmarshal([]byte(typed), &source)
	}
	for model, raw := range source {
		model = strings.TrimSpace(model)
		capability := strings.ToLower(strings.TrimSpace(fmt.Sprint(raw)))
		if model != "" && (capability == "text" || capability == "image" || capability == "video" || capability == "audio") {
			result[model] = capability
		}
	}
	return result
}

func firstString(values []string, fallback string) string {
	for _, value := range values {
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			return trimmed
		}
	}
	return fallback
}

func clampFloat(value, min, max float64) float64 {
	if value < min {
		return min
	}
	if value > max {
		return max
	}
	return value
}

func readEnvObject(path string) (map[string]string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return map[string]string{}, nil
		}
		return nil, err
	}
	result := map[string]string{}
	for _, line := range strings.Split(string(data), "\n") {
		key, value, ok := parseEnvAssignment(line)
		if ok {
			result[key] = value
		}
	}
	return result, nil
}

func parseEnvAssignment(line string) (string, string, bool) {
	stripped := strings.TrimSpace(line)
	if stripped == "" || strings.HasPrefix(stripped, "#") {
		return "", "", false
	}
	stripped = strings.TrimSpace(strings.TrimPrefix(stripped, "export "))
	key, value, ok := strings.Cut(stripped, "=")
	if !ok {
		return "", "", false
	}
	key = strings.TrimSpace(key)
	if !envKeyRE.MatchString(key) {
		return "", "", false
	}
	return key, unquoteEnvValue(value), true
}

func unquoteEnvValue(value string) string {
	value = strings.TrimSpace(value)
	if len(value) >= 2 && value[0] == value[len(value)-1] && (value[0] == '"' || value[0] == '\'') {
		inner := value[1 : len(value)-1]
		if value[0] == '"' {
			var decoded strings.Builder
			decoded.Grow(len(inner))
			for index := 0; index < len(inner); index++ {
				if inner[index] == '$' && index+1 < len(inner) && inner[index+1] == '$' {
					decoded.WriteByte('$')
					index++
					continue
				}
				if inner[index] != '\\' || index+1 >= len(inner) {
					decoded.WriteByte(inner[index])
					continue
				}
				switch inner[index+1] {
				case 'n':
					decoded.WriteByte('\n')
				case 'r':
					decoded.WriteByte('\r')
				case 't':
					decoded.WriteByte('\t')
				case '"', '\\':
					decoded.WriteByte(inner[index+1])
				default:
					decoded.WriteByte('\\')
					continue
				}
				index++
			}
			inner = decoded.String()
		}
		return inner
	}
	for index, char := range value {
		if char == '#' && (index == 0 || value[index-1] == ' ' || value[index-1] == '\t') {
			return strings.TrimRight(value[:index], " \t")
		}
	}
	return value
}

func stringifyEnvValue(value any) string {
	switch v := value.(type) {
	case bool:
		if v {
			return "true"
		}
		return "false"
	case []string:
		return strings.Join(v, ",")
	case []any:
		items := make([]string, 0, len(v))
		for _, item := range v {
			if s := strings.TrimSpace(fmt.Sprint(item)); s != "" {
				items = append(items, s)
			}
		}
		return strings.Join(items, ",")
	default:
		return strings.TrimSpace(fmt.Sprint(util.ValueOr(value, "")))
	}
}

func stringifySettingEnvValue(settingKey string, value any) string {
	switch settingKey {
	case "relay_database_password":
		return fmt.Sprint(util.ValueOr(value, ""))
	case "prompt_sources":
		value = normalizePromptSourcesValue(value)
	case "storage":
		value = normalizeStorageSetting(value)
	case "model_call_methods":
		value, _ = decodeModelCallMethods(value)
	case "image_model_definitions":
		value, _ = decodeImageModelDefinitions(value)
	case "model_groups":
		value = normalizeModelGroups(value)
	case "relay_text_group", "relay_image_group", "relay_video_group", "relay_audio_group":
		value = normalizeRelayCreationGroups(value)
	default:
		return stringifyEnvValue(value)
	}
	encoded, err := json.Marshal(value)
	if err == nil {
		return string(encoded)
	}
	return "[]"
}

func normalizeStorageSetting(value any) model.StorageSetting {
	var setting model.StorageSetting
	switch typed := value.(type) {
	case model.StorageSetting:
		setting = typed
		setting.Providers = append([]model.StorageProvider(nil), typed.Providers...)
	case *model.StorageSetting:
		if typed != nil {
			setting = *typed
			setting.Providers = append([]model.StorageProvider(nil), typed.Providers...)
		}
	default:
		if text, ok := value.(string); ok {
			_ = json.Unmarshal([]byte(strings.TrimSpace(text)), &setting)
		} else if value != nil {
			if encoded, err := json.Marshal(value); err == nil {
				_ = json.Unmarshal(encoded, &setting)
			}
		}
	}
	if setting.Mode == "" {
		setting.AllowUserGlobalProvider = true
	}
	if setting.CapacityLimitBytes <= 0 {
		setting.CapacityLimitBytes = 9 * 1024 * 1024 * 1024
	}
	if setting.LocalCapacityLimitBytes < 0 {
		setting.LocalCapacityLimitBytes = 0
	}
	if setting.CapacityCheck.Cron == "" {
		setting.CapacityCheck.Cron = "0 */6 * * *"
	}
	if setting.Providers == nil {
		setting.Providers = []model.StorageProvider{}
	}
	for index := range setting.Providers {
		setting.Providers[index] = normalizeStorageProvider(setting.Providers[index])
	}
	setting.Mode = "server_local"
	if setting.AllowUserProvider {
		setting.Mode = "server_user_or_local"
	}
	for _, provider := range setting.Providers {
		if provider.Enabled {
			setting.Mode = "server_external"
			break
		}
	}
	return setting
}

func normalizeStorageProvider(provider model.StorageProvider) model.StorageProvider {
	provider.Name = strings.TrimSpace(provider.Name)
	provider.Type = strings.ToLower(strings.TrimSpace(provider.Type))
	if provider.Type == "" {
		provider.Type = model.StorageProviderTypeS3
	}
	provider.Endpoint = strings.TrimRight(strings.TrimSpace(provider.Endpoint), "/")
	provider.Bucket = strings.TrimSpace(provider.Bucket)
	provider.AccessKeyID = strings.TrimSpace(provider.AccessKeyID)
	provider.Username = strings.TrimSpace(provider.Username)
	provider.PathPrefix = strings.Trim(strings.TrimSpace(provider.PathPrefix), "/")
	if provider.Type == model.StorageProviderTypeWebDAV && provider.PathPrefix == "" {
		provider.PathPrefix = "assets"
	}
	if provider.Type == model.StorageProviderTypeS3 && strings.TrimSpace(provider.Region) == "" {
		provider.Region = "auto"
	}
	if provider.ID == "" {
		provider.ID = "storage-" + util.SHA256Hex(strings.Join([]string{
			provider.OwnerUserID, provider.Type, provider.Name, provider.Endpoint, provider.Bucket, provider.PathPrefix,
		}, "\x00"))[:16]
	}
	if provider.Weight <= 0 {
		provider.Weight = 1
	}
	return provider
}

func keepStorageProviderSecrets(setting *model.StorageSetting, saved model.StorageSetting) {
	if setting == nil {
		return
	}
	for index := range setting.Providers {
		provider := &setting.Providers[index]
		var previous *model.StorageProvider
		for savedIndex := range saved.Providers {
			if provider.ID != "" && provider.ID == saved.Providers[savedIndex].ID {
				previous = &saved.Providers[savedIndex]
				break
			}
		}
		if previous == nil {
			continue
		}
		if strings.TrimSpace(provider.SecretAccessKey) == "" {
			provider.SecretAccessKey = previous.SecretAccessKey
		}
		if provider.Password == "" {
			provider.Password = previous.Password
		}
	}
}

func validateStorageSetting(setting model.StorageSetting) error {
	if _, err := cron.ParseStandard(setting.CapacityCheck.Cron); err != nil {
		return fmt.Errorf("storage capacity check cron is invalid: %w", err)
	}
	enabledType := ""
	for _, provider := range setting.Providers {
		if provider.Type != model.StorageProviderTypeS3 && provider.Type != model.StorageProviderTypeWebDAV {
			return errors.New("storage provider type must be s3 or webdav")
		}
		if provider.Endpoint != "" {
			if provider.Type == model.StorageProviderTypeS3 {
				if err := validateS3Endpoint(provider.Endpoint); err != nil {
					return err
				}
			} else if err := validateWebDAVEndpoint(provider.Endpoint); err != nil {
				return err
			}
		}
		if provider.PublicBaseURL != "" {
			if err := validateAbsoluteHTTPURL(provider.PublicBaseURL); err != nil {
				return errors.New("storage provider public base URL must be an absolute http(s) URL")
			}
		}
		if !provider.Enabled {
			continue
		}
		if provider.Type == model.StorageProviderTypeS3 && (provider.Endpoint == "" || provider.Bucket == "" || provider.AccessKeyID == "" || provider.SecretAccessKey == "") {
			return errors.New("enabled S3 provider is incomplete")
		}
		if provider.Type == model.StorageProviderTypeWebDAV && (provider.Endpoint == "" || provider.Username == "" || provider.Password == "") {
			return errors.New("enabled WebDAV provider is incomplete")
		}
		if enabledType == "" {
			enabledType = provider.Type
		} else if enabledType != provider.Type {
			return errors.New("S3/R2 and WebDAV providers cannot be enabled at the same time")
		}
	}
	return nil
}

func normalizePromptSourcesValue(value any) []any {
	switch v := value.(type) {
	case []any:
		out := make([]any, len(v))
		for index, item := range v {
			out[index] = clonePromptSourceValue(item)
		}
		return out
	case []map[string]any:
		out := make([]any, 0, len(v))
		for _, item := range v {
			out = append(out, clonePromptSourceValue(item))
		}
		return out
	case string:
		var decoded any
		if err := json.Unmarshal([]byte(strings.TrimSpace(v)), &decoded); err == nil {
			return normalizePromptSourcesValue(decoded)
		}
	}
	return []any{}
}

func clonePromptSourceValue(value any) any {
	switch v := value.(type) {
	case map[string]any:
		out := make(map[string]any, len(v))
		for key, item := range v {
			out[key] = clonePromptSourceValue(item)
		}
		return out
	case []any:
		out := make([]any, len(v))
		for index, item := range v {
			out[index] = clonePromptSourceValue(item)
		}
		return out
	case []string:
		return append([]string(nil), v...)
	default:
		return value
	}
}

func writeEnvUpdates(path string, updates map[string]string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	var lines []string
	if data, err := os.ReadFile(path); err == nil {
		lines = strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
		if len(lines) > 0 && lines[len(lines)-1] == "" {
			lines = lines[:len(lines)-1]
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("read environment file %q: %w", path, err)
	}
	pending := map[string]string{}
	for key, value := range updates {
		pending[key] = value
	}
	next := make([]string, 0, len(lines)+len(updates)+1)
	for _, line := range lines {
		key, _, ok := parseEnvAssignment(line)
		if ok {
			if value, exists := updates[key]; exists {
				next = append(next, formatEnvAssignment(key, value))
				delete(pending, key)
				continue
			}
		}
		next = append(next, line)
	}
	if len(pending) > 0 {
		if len(next) > 0 && strings.TrimSpace(next[len(next)-1]) != "" {
			next = append(next, "")
		}
		keys := make([]string, 0, len(pending))
		for key := range pending {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		for _, key := range keys {
			next = append(next, formatEnvAssignment(key, pending[key]))
		}
	}
	if err := os.WriteFile(path, []byte(strings.TrimRight(strings.Join(next, "\n"), "\n")+"\n"), 0o600); err != nil {
		return err
	}
	if err := os.Chmod(path, 0o600); err != nil {
		return fmt.Errorf("protect environment file %q: %w", path, err)
	}
	return nil
}

func formatEnvAssignment(key, value string) string {
	return key + "=" + formatEnvValue(value)
}

func formatEnvValue(value string) string {
	if value == "" {
		return ""
	}
	if unquotedEnvRE.MatchString(value) {
		return value
	}
	value = strings.ReplaceAll(value, `\`, `\\`)
	value = strings.ReplaceAll(value, `"`, `\"`)
	value = strings.ReplaceAll(value, "\r", `\r`)
	value = strings.ReplaceAll(value, "\t", `\t`)
	value = strings.ReplaceAll(value, "\n", `\n`)
	// Compose reads this file too; escape interpolation without changing the value.
	value = strings.ReplaceAll(value, "$", "$$")
	return `"` + value + `"`
}
