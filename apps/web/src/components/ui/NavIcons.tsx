import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

/**
 * NodeFlow 自绘双色导航图标体系（纯本地 SVG，零外网依赖）
 * - 20×20 柔和圆角底座（rounded-[6px]）+ 14×14 双色线面图形；
 * - active：底座转为白色微浮起，保证在激活柔底上依旧清晰；
 * - 所有图标 aria-hidden，语义由外层导航文案/aria-label 承载。
 */

export interface NavIconProps {
  active?: boolean;
  className?: string;
}

interface Tone {
  bg: string;
  main: string;
  soft: string;
}

const TONES = {
  indigo: { bg: '#EDF0FE', main: '#3250EB', soft: '#A9B6F7' },
  amber: { bg: '#FFF2E6', main: '#E5700F', soft: '#FFC992' },
  blue: { bg: '#E8F0FF', main: '#2F6BEA', soft: '#9DBBF8' },
  green: { bg: '#E6F6EA', main: '#2C9B3E', soft: '#9AD8A5' },
  slate: { bg: '#EFF0F2', main: '#545A64', soft: '#B7BCC4' },
} satisfies Record<string, Tone>;

function IconBase({
  tone,
  active,
  className,
  children,
}: NavIconProps & { tone: Tone; children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex w-5 h-5 items-center justify-center rounded-[6px] shrink-0 transition-[background-color,box-shadow] duration-150',
        active && 'shadow-[0_0_0_1px_rgba(50,80,235,0.14),0_1px_2px_rgba(28,31,35,0.06)]',
        className,
      )}
      style={{ backgroundColor: active ? '#FFFFFF' : tone.bg }}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </svg>
    </span>
  );
}

/** 品牌 Logo：柔和圆角流式节点标志 */
export function BrandLogoIcon({ className, size = 28 }: { className?: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex items-center justify-center rounded-[8px] shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_1px_2px_rgba(50,80,235,0.28)]',
        className,
      )}
      style={{
        width: size,
        height: size,
        background: 'linear-gradient(140deg, #5A74F5 0%, #3250EB 55%, #2A3FD0 100%)',
      }}
    >
      <svg
        width={Math.round(size * 0.6)}
        height={Math.round(size * 0.6)}
        viewBox="0 0 16 16"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4.5 4.5h3.2a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1.5" />
        <rect x="2.2" y="2.2" width="4.6" height="4.6" rx="1.6" fill="#FFFFFF" />
        <circle cx="11.7" cy="11.5" r="2.4" fill="#FFFFFF" fillOpacity="0.92" />
        <circle cx="11.7" cy="4.5" r="1.3" fill="#FFFFFF" fillOpacity="0.6" />
      </svg>
    </span>
  );
}

/** 我的工作：浅靛蓝柔底 + 双色清单 */
export function MyWorkIcon(props: NavIconProps) {
  const t = TONES.indigo;
  return (
    <IconBase tone={t} {...props}>
      <rect x="2.8" y="2.6" width="10.4" height="11" rx="2.2" fill={t.soft} fillOpacity="0.45" stroke={t.main} />
      <path d="M5.4 6.6l1.2 1.2 2.3-2.4" stroke={t.main} />
      <path d="M5.6 10.6h4.8" stroke={t.main} strokeOpacity="0.55" />
    </IconBase>
  );
}

/** 通知中心：浅暖琥珀柔底 + 双色铃铛 */
export function NotificationIcon(props: NavIconProps) {
  const t = TONES.amber;
  return (
    <IconBase tone={t} {...props}>
      <path
        d="M8 2.4a3.9 3.9 0 0 0-3.9 3.9v2.3l-1.2 2.1h10.2l-1.2-2.1V6.3A3.9 3.9 0 0 0 8 2.4z"
        fill={t.soft}
        fillOpacity="0.6"
        stroke={t.main}
      />
      <path d="M6.5 12.9a1.6 1.6 0 0 0 3 0" stroke={t.main} />
    </IconBase>
  );
}

/** 节点流工作项类型：浅蓝柔底 + 分叉节点流 */
export function NodeFlowTypeIcon(props: NavIconProps) {
  const t = TONES.blue;
  return (
    <IconBase tone={t} {...props}>
      <path d="M4.5 5.8v4.4" stroke={t.soft} strokeWidth="1.5" />
      <path d="M4.5 6.6c0 1.6 1.1 2 2.8 2h2.6" stroke={t.main} />
      <circle cx="4.5" cy="4" r="1.7" fill={t.main} />
      <circle cx="4.5" cy="12" r="1.7" fill="#FFFFFF" stroke={t.main} strokeWidth="1.3" />
      <circle cx="11.6" cy="8.6" r="1.7" fill={t.soft} stroke={t.main} strokeWidth="1.3" />
    </IconBase>
  );
}

/** 状态流工作项类型：浅翠绿柔底 + 环形状态流转 */
export function StateFlowTypeIcon(props: NavIconProps) {
  const t = TONES.green;
  return (
    <IconBase tone={t} {...props}>
      <path d="M12.6 8a4.6 4.6 0 0 1-7.9 3.2" stroke={t.main} />
      <path d="M3.4 8a4.6 4.6 0 0 1 7.9-3.2" stroke={t.soft} strokeWidth="1.5" />
      <path d="M11.6 2.9v2.2H9.4" stroke={t.soft} strokeWidth="1.5" />
      <path d="M4.4 13.1v-2.2h2.2" stroke={t.main} />
      <circle cx="8" cy="8" r="1.6" fill={t.main} />
    </IconBase>
  );
}

/** 空间配置：浅冷灰柔底 + 双色滑块 */
export function SpaceConfigIcon(props: NavIconProps) {
  const t = TONES.slate;
  return (
    <IconBase tone={t} {...props}>
      <path d="M2.8 5.2h10.4M2.8 10.8h10.4" stroke={t.soft} strokeWidth="1.5" />
      <circle cx="10.2" cy="5.2" r="1.8" fill="#FFFFFF" stroke={t.main} strokeWidth="1.4" />
      <circle cx="5.8" cy="10.8" r="1.8" fill={t.main} stroke={t.main} strokeWidth="1.4" />
    </IconBase>
  );
}

/** 空间置顶：温润琥珀小星标 */
export function PinStarIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={cn('w-4 h-4 shrink-0', className)}
      viewBox="0 0 16 16"
      fill="none"
      strokeLinejoin="round"
    >
      <path
        d="M8 2.3l1.65 3.4 3.7.52-2.68 2.6.64 3.7L8 10.78l-3.31 1.74.64-3.7-2.68-2.6 3.7-.52L8 2.3z"
        fill="#FFD666"
        stroke="#E5A000"
        strokeWidth="1.2"
      />
      <path d="M6.6 6.9l.4-.06" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

/** 通知提醒类别微图标：超期 / 临期 / 评论 @ / 解锁待办 / 指派 */
const KIND_TONES: Record<string, Tone> = {
  overdue: { bg: '#FEECE9', main: '#E03A22', soft: '#F8A799' },
  due_soon: { bg: '#FFF2E3', main: '#DE7400', soft: '#FFC777' },
  comment_mention: { bg: '#EDF0FE', main: '#3250EB', soft: '#A9B6F7' },
  unlocked: { bg: '#E6F6EA', main: '#2C9B3E', soft: '#9AD8A5' },
  assigned: { bg: '#F2EFFE', main: '#6F5FF4', soft: '#C2B9FA' },
};
const DEFAULT_KIND_TONE: Tone = { bg: '#EFF0F2', main: '#646A73', soft: '#B7BCC4' };

export function NoticeKindIcon({
  kind,
  className,
  bare = false,
}: {
  kind: string;
  className?: string;
  /** bare：去掉柔底，用于嵌入已有语义色底的徽标内 */
  bare?: boolean;
}) {
  const t = KIND_TONES[kind] ?? DEFAULT_KIND_TONE;
  let glyph: ReactNode;
  switch (kind) {
    case 'overdue':
      glyph = (
        <>
          <circle cx="8" cy="8.6" r="5" fill={t.soft} fillOpacity="0.5" stroke={t.main} />
          <path d="M8 6.2v2.6" stroke={t.main} strokeWidth="1.6" />
          <circle cx="8" cy="10.9" r="0.85" fill={t.main} />
          <path d="M3 3.6l1.6-1.2M13 3.6l-1.6-1.2" stroke={t.main} />
        </>
      );
      break;
    case 'due_soon':
      glyph = (
        <>
          <path d="M4.6 2.6h6.8M4.6 13.4h6.8" stroke={t.main} />
          <path d="M5.4 2.8c0 2.8 2.6 3.4 2.6 5.2s-2.6 2.4-2.6 5.2h5.2c0-2.8-2.6-3.4-2.6-5.2s2.6-2.4 2.6-5.2" fill={t.soft} fillOpacity="0.55" stroke={t.main} />
        </>
      );
      break;
    case 'comment_mention':
      glyph = (
        <>
          <path d="M2.8 4.6a2 2 0 0 1 2-2h6.4a2 2 0 0 1 2 2v4.6a2 2 0 0 1-2 2H7.4l-2.8 2.2v-2.2a2 2 0 0 1-1.8-2V4.6z" fill={t.soft} fillOpacity="0.5" stroke={t.main} />
          <circle cx="8" cy="6.9" r="1.3" stroke={t.main} strokeWidth="1.2" />
          <path d="M9.3 6.9v.5a.9.9 0 0 0 1.8 0v-.5a3.1 3.1 0 1 0-1.4 2.6" stroke={t.main} strokeWidth="1.2" />
        </>
      );
      break;
    case 'unlocked':
      glyph = (
        <>
          <rect x="3.2" y="7" width="9.6" height="6.6" rx="1.8" fill={t.soft} fillOpacity="0.55" stroke={t.main} />
          <path d="M5.4 7V5.2a2.6 2.6 0 0 1 5-1" stroke={t.main} />
          <circle cx="8" cy="10.3" r="1" fill={t.main} />
        </>
      );
      break;
    case 'assigned':
      glyph = (
        <>
          <circle cx="6.6" cy="5.4" r="2.4" fill={t.soft} fillOpacity="0.6" stroke={t.main} />
          <path d="M2.6 13.2c.4-2.3 2-3.5 4-3.5 1 0 1.9.3 2.6.8" stroke={t.main} />
          <path d="M10.6 12h3M12.2 10.4l1.6 1.6-1.6 1.6" stroke={t.main} />
        </>
      );
      break;
    default:
      glyph = <circle cx="8" cy="8" r="3" fill={t.soft} stroke={t.main} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex w-[18px] h-[18px] items-center justify-center rounded-[5px] shrink-0', className)}
      style={{ backgroundColor: bare ? 'transparent' : t.bg }}
    >
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        {glyph}
      </svg>
    </span>
  );
}
