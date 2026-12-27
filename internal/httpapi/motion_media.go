package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"

	"chatgpt2api/internal/service"

	"github.com/google/uuid"
)

type motionMediaRef struct {
	ID         string `json:"id"`
	Kind       string `json:"kind"`
	DurationMS int64  `json:"durationMs"`
	HasAudio   *bool  `json:"hasAudio"`
	Width      uint32 `json:"width,omitempty"`
	Height     uint32 `json:"height,omitempty"`
	PreviewID  string `json:"previewId,omitempty"`
}

func parseMotionMedia(raw any, imageIDs []string) ([]motionMediaRef, error) {
	data, err := json.Marshal(raw)
	if err != nil {
		return nil, err
	}
	var refs []motionMediaRef
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&refs) != nil || len(refs) == 0 {
		return nil, fmt.Errorf("音视频素材列表无效")
	}
	seen := make(map[string]bool)
	for _, id := range imageIDs {
		seen[id] = true
	}
	unique := func(id string) bool {
		parsed, err := uuid.Parse(id)
		if err != nil || parsed.String() != id || seen[id] {
			return false
		}
		seen[id] = true
		return true
	}
	for _, ref := range refs {
		if !unique(ref.ID) || ref.DurationMS <= 0 || ref.HasAudio == nil {
			return nil, fmt.Errorf("音视频素材编号重复或信息无效")
		}
		switch ref.Kind {
		case "video":
			if ref.Width == 0 || ref.Height == 0 || !unique(ref.PreviewID) {
				return nil, fmt.Errorf("视频尺寸或预览图无效")
			}
		case "audio":
			if !*ref.HasAudio || ref.Width != 0 || ref.Height != 0 || ref.PreviewID != "" {
				return nil, fmt.Errorf("音频素材信息无效")
			}
		default:
			return nil, fmt.Errorf("不支持的素材类型")
		}
	}
	return refs, nil
}

// Check container signatures without decoding the original on the server.
func isMotionMedia(kind, mime string, header []byte) bool {
	if kind == "audio" {
		switch mime {
		case "audio/wav":
			return len(header) >= 12 && string(header[:4]) == "RIFF" && string(header[8:12]) == "WAVE"
		case "audio/mpeg":
			return validMP3Reference(header)
		}
		return false
	}
	switch mime {
	case "video/mp4", "video/quicktime":
		_, _, ok := videoReferenceFileType(header, "clip.mp4")
		return ok
	case "video/webm":
		return bytes.HasPrefix(header, []byte{0x1a, 0x45, 0xdf, 0xa3}) && bytes.Contains(header, []byte("webm"))
	case "image/gif":
		return bytes.HasPrefix(header, []byte("GIF87a")) || bytes.HasPrefix(header, []byte("GIF89a"))
	}
	return false
}

func (a *App) motionMedia(ctx context.Context, identity service.Identity, raw any) ([]service.MotionMedia, error) {
	if raw == nil {
		return nil, nil
	}
	refs, err := parseMotionMedia(raw, nil)
	if err != nil {
		return nil, err
	}
	var media []service.MotionMedia
	var videos, audios int
	for _, ref := range refs {
		var label string
		if ref.Kind == "video" {
			videos++
			label = fmt.Sprintf("视频%d", videos)
		} else {
			audios++
			label = fmt.Sprintf("音频%d", audios)
		}
		object, err := a.storageFiles.DownloadForIdentity(ctx, identityScope(identity), false, ref.ID, "bytes=0-65535")
		if err != nil {
			return nil, fmt.Errorf("无法读取%s，请检查素材及访问权限", label)
		}
		header, err := io.ReadAll(io.LimitReader(object.Stream, 65536))
		object.Stream.Close()
		mime := object.Object.MIMEType
		// Skip large ID3 artwork with a bounded range instead of loading it into memory.
		if err == nil && mime == "audio/mpeg" {
			offset := mp3AudioOffset(header)
			if offset > len(header)-4 && offset > 0 && int64(offset+4) <= object.Object.Bytes {
				part, readErr := a.storageFiles.DownloadForIdentity(ctx, identityScope(identity), false, ref.ID, fmt.Sprintf("bytes=%d-%d", offset, offset+65535))
				if readErr != nil {
					return nil, fmt.Errorf("无法读取%s的音频数据", label)
				}
				header, err = io.ReadAll(io.LimitReader(part.Stream, 65536))
				part.Stream.Close()
			}
		}
		if err != nil || !isMotionMedia(ref.Kind, mime, header) || mime == "image/gif" && *ref.HasAudio {
			return nil, fmt.Errorf("%s 格式无效，请重新上传", label)
		}
		item := service.MotionMedia{Label: fmt.Sprintf("%s · %.3f 秒", label, float64(ref.DurationMS)/1000)}
		if ref.Kind == "video" {
			images, err := a.motionImages(ctx, identity, []string{ref.PreviewID})
			if err != nil {
				return nil, fmt.Errorf("%s 预览图无法读取，请重新上传", label)
			}
			sound := "无声"
			if *ref.HasAudio {
				sound = "含原声"
			}
			if mime == "image/gif" {
				sound = "无声 GIF，自动循环"
			}
			item.Label += fmt.Sprintf(" · %d×%d · %s · 预览从左至右为 10%%、50%%、90%% 处", ref.Width, ref.Height, sound)
			item.Preview = images[0].Preview
		}
		media = append(media, item)
	}
	return media, nil
}
