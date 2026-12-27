import { Shield, UserCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cn } from '../../lib/utils';
import { Select } from '../ui';

export interface UserSwitcherProps {
  collapsed?: boolean;
  className?: string;
}

export function UserSwitcher({ collapsed = false, className }: UserSwitcherProps) {
  const { users, currentUser, setCurrentUserId } = useApp();

  if (!currentUser) return null;

  if (collapsed) {
    return (
      <div
        className={cn('flex items-center justify-center', className)}
        title={`${currentUser.displayName}（${currentUser.isSpaceAdmin ? '管理员' : '成员'}）`}
      >
        <div
          className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0"
          style={{ backgroundColor: currentUser.avatarColor }}
        >
          {currentUser.displayName.slice(0, 1)}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex items-center gap-2 min-w-0 flex-1 rounded-[8px] border border-border bg-surface px-2 h-8',
        className,
      )}
    >
      <div
        className="w-5 h-5 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0"
        style={{ backgroundColor: currentUser.avatarColor }}
      >
        {currentUser.displayName.slice(0, 1)}
      </div>
      <Select
        aria-label="切换模拟用户"
        value={currentUser.id}
        onChange={(e) => setCurrentUserId(e.target.value)}
        className="h-6 flex-1 min-w-0 px-0 pr-5 text-xs font-medium text-ink-0 bg-transparent border-0 shadow-none focus-visible:outline-none"
      >
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.displayName}
          </option>
        ))}
      </Select>
      <span
        className={cn(
          'inline-flex items-center gap-0.5 text-xs font-medium px-1.5 h-5 rounded-[6px] shrink-0',
          currentUser.isSpaceAdmin
            ? 'bg-primary-light text-primary'
            : 'bg-fill-0 text-ink-2',
        )}
        title={currentUser.isSpaceAdmin ? '空间管理员' : '协作人员'}
      >
        {currentUser.isSpaceAdmin ? (
          <Shield className="w-3 h-3" />
        ) : (
          <UserCheck className="w-3 h-3" />
        )}
      </span>
    </div>
  );
}
