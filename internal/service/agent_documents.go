package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"chatgpt2api/internal/storage"
)

func readAgentDocument(store storage.VersionedDocumentBackend, name string, target any) (string, error) {
	if store == nil {
		return "", errors.New("缺少 Agent 存储服务")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(taskStorageTimeout.Load()))
	defer cancel()
	version, err := store.ReadVersionedJSON(ctx, name, target)
	if errors.Is(err, context.DeadlineExceeded) {
		return "", fmt.Errorf("数据库读取超时，请稍后继续执行: %w", err)
	}
	return version, err
}

func writeAgentDocument(store storage.VersionedDocumentBackend, name string, version *string, data json.RawMessage) error {
	if store == nil {
		return errors.New("缺少 Agent 存储服务")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(taskStorageTimeout.Load()))
	defer cancel()
	next, err := store.WriteVersionedJSON(ctx, name, *version, data)
	if errors.Is(err, context.DeadlineExceeded) {
		return fmt.Errorf("数据库写入超时，请核对已保存进度后继续: %w", err)
	}
	if err == nil {
		*version = next
	}
	return err
}
