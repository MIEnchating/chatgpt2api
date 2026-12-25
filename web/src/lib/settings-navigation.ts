import { ArchiveIcon as Archive } from "@phosphor-icons/react/dist/csr/Archive";
import { BellSimpleIcon as Bell } from "@phosphor-icons/react/dist/csr/BellSimple";
import { FilmSlateIcon as Clapperboard } from "@phosphor-icons/react/dist/csr/FilmSlate";
import { DatabaseIcon as Database } from "@phosphor-icons/react/dist/csr/Database";
import { HardDriveIcon as HardDrive } from "@phosphor-icons/react/dist/csr/HardDrive";
import { ImageSquareIcon as ImageIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { KeyIcon as KeyRound } from "@phosphor-icons/react/dist/csr/Key";
import { ListChecksIcon as ListChecks } from "@phosphor-icons/react/dist/csr/ListChecks";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { PaletteIcon as Palette } from "@phosphor-icons/react/dist/csr/Palette";
import { ScrollIcon as ScrollText } from "@phosphor-icons/react/dist/csr/Scroll";
import { GearSixIcon } from "@phosphor-icons/react/dist/csr/GearSix";
import { SlidersHorizontalIcon as Settings2 } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { SparkleIcon as Sparkles } from "@phosphor-icons/react/dist/csr/Sparkle";
import { UserCircleIcon as UserCircle2 } from "@phosphor-icons/react/dist/csr/UserCircle";
import type { Icon } from "@phosphor-icons/react";
import { canAccessPath, type StoredAuthSession } from "@/lib/auth-session";

export type SettingsNavigationItem = {
  id: string;
  label: string;
  icon: Icon;
  group: string;
  href: string;
  keywords: string;
  adminOnly?: boolean;
};

export const personalSettingsSections: SettingsNavigationItem[] = [
  { id: "account", label: "账户信息", icon: UserCircle2, group: "账户", href: "/profile#account", keywords: "账户 余额 额度 登录来源" },
  { id: "appearance", label: "外观", icon: Palette, group: "账户", href: "/profile#appearance", keywords: "主题 浅色 深色 界面" },
  { id: "keys", label: "API 密钥", icon: KeyRound, group: "创作与资源", href: "/profile#keys", keywords: "Key API 自定义 接口" },
  { id: "creation", label: "创作偏好", icon: Settings2, group: "创作与资源", href: "/profile#creation", keywords: "默认 模型 生成 图片 视频 音频" },
  { id: "storage", label: "资产存储", icon: HardDrive, group: "创作与资源", href: "/profile#storage", keywords: "S3 R2 WebDAV 个人 外部存储" },
];

const systemSettingsSections: SettingsNavigationItem[] = [
  { id: "config", label: "站点与运行", icon: GearSixIcon, group: "站点管理", href: "/settings#config", keywords: "网站 品牌 数据库 网络 代理 限制" },
  { id: "login-page-image", label: "登录页展示", icon: ImageIcon, group: "站点管理", href: "/settings#login-page-image", keywords: "登录 图片 展示 品牌" },
  { id: "announcements", label: "公告发布", icon: Bell, group: "站点管理", href: "/settings#announcements", keywords: "公告 通知 消息", adminOnly: true },
  { id: "model-config", label: "模型服务", icon: Sparkles, group: "模型与素材", href: "/settings#model-config", adminOnly: true, keywords: "全局 模型 渠道 文本 图片 视频 音频" },
  { id: "model-groups", label: "模型分组", icon: SquaresFourIcon, group: "模型与素材", href: "/settings#model-groups", adminOnly: true, keywords: "模型 分组 协议 调用 继承 排序" },
  { id: "video-model-contracts", label: "视频契约", icon: Clapperboard, group: "模型与素材", href: "/settings#video-model-contracts", keywords: "视频 契约 请求 参数 轮询", adminOnly: true },
  { id: "prompt-sources", label: "素材来源", icon: ListChecks, group: "模型与素材", href: "/settings#prompt-sources", keywords: "素材 同步 来源", adminOnly: true },
  { id: "image-object-storage", label: "全局存储", icon: Database, group: "存储与维护", href: "/settings#image-object-storage", keywords: "S3 R2 WebDAV 外部存储 配置" },
  { id: "media-storage-governance", label: "媒体清理", icon: Archive, group: "存储与维护", href: "/settings#media-storage-governance", keywords: "图片 视频 音频 资产 空间 保留 治理" },
  { id: "log-governance", label: "日志与清理", icon: ScrollText, group: "存储与维护", href: "/settings#log-governance", keywords: "日志 保留 清理 治理" },
];

export function getSystemSettingsSections(session: StoredAuthSession) {
  if (!canAccessPath(session, "/settings")) return [];
  return systemSettingsSections.filter((item) => !item.adminOnly || session.role === "admin");
}
