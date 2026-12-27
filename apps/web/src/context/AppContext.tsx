import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  IndexedDbRepository,
  type IRepository,
  type Notification,
  type Space,
  type User,
  type WorkItemType,
} from '@nodeflow/domain';

const CURRENT_USER_STORAGE_KEY = 'nodeflow_current_user_id';
const CURRENT_SPACE_STORAGE_KEY = 'nodeflow_current_space_id';

interface AppContextValue {
  repo: IRepository;
  ready: boolean;
  users: User[];
  currentUser: User | null;
  setCurrentUserId: (userId: string) => void;
  spaces: Space[];
  currentSpace: Space | null;
  setCurrentSpaceId: (spaceId: string) => void;
  workItemTypes: WorkItemType[];
  notifications: Notification[];
  unreadCount: number;
  dataVersion: number;
  refreshWorkspace: () => Promise<void>;
  resetDemoData: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const repo = useMemo<IRepository>(() => new IndexedDbRepository(), []);

  const [ready, setReady] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [currentUserId, setCurrentUserIdState] = useState<string>(() => {
    try {
      return localStorage.getItem(CURRENT_USER_STORAGE_KEY) || 'u_owner';
    } catch {
      return 'u_owner';
    }
  });
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [currentSpaceId, setCurrentSpaceIdState] = useState<string>(() => {
    try {
      return localStorage.getItem(CURRENT_SPACE_STORAGE_KEY) || 'sp_general';
    } catch {
      return 'sp_general';
    }
  });
  const [workItemTypes, setWorkItemTypes] = useState<WorkItemType[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [dataVersion, setDataVersion] = useState(0);

  const loadWorkspace = useCallback(
    async (activeSpaceId?: string, activeUserId?: string) => {
      await repo.init();
      const [loadedUsers, loadedSpaces] = await Promise.all([
        repo.listUsers(),
        repo.listSpaces(),
      ]);

      setUsers(loadedUsers);
      setSpaces(loadedSpaces);

      const resolvedSpaceId =
        loadedSpaces.find((s) => s.id === (activeSpaceId ?? currentSpaceId))?.id ??
        loadedSpaces[0]?.id ??
        '';
      if (resolvedSpaceId && resolvedSpaceId !== currentSpaceId) {
        setCurrentSpaceIdState(resolvedSpaceId);
      }

      const resolvedUserId =
        loadedUsers.find((u) => u.id === (activeUserId ?? currentUserId))?.id ??
        loadedUsers[0]?.id ??
        '';
      if (resolvedUserId && resolvedUserId !== currentUserId) {
        setCurrentUserIdState(resolvedUserId);
      }

      const [loadedTypes, loadedNotifications] = await Promise.all([
        resolvedSpaceId ? repo.listWorkItemTypes(resolvedSpaceId) : Promise.resolve([]),
        resolvedUserId ? repo.listNotifications(resolvedUserId) : Promise.resolve([]),
      ]);

      setWorkItemTypes(loadedTypes);
      setNotifications(loadedNotifications);
      setDataVersion((v) => v + 1);
      setReady(true);
    },
    [repo, currentSpaceId, currentUserId],
  );

  useEffect(() => {
    void loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setCurrentUserId = useCallback(
    (userId: string) => {
      setCurrentUserIdState(userId);
      try {
        localStorage.setItem(CURRENT_USER_STORAGE_KEY, userId);
      } catch {
        // ignore storage failure
      }
      void repo.listNotifications(userId).then((items) => {
        setNotifications(items);
      });
    },
    [repo],
  );

  const setCurrentSpaceId = useCallback(
    (spaceId: string) => {
      setCurrentSpaceIdState(spaceId);
      try {
        localStorage.setItem(CURRENT_SPACE_STORAGE_KEY, spaceId);
      } catch {
        // ignore storage failure
      }
      void repo.listWorkItemTypes(spaceId).then((types) => {
        setWorkItemTypes(types);
      });
    },
    [repo],
  );

  const refreshWorkspace = useCallback(async () => {
    await loadWorkspace(currentSpaceId, currentUserId);
  }, [loadWorkspace, currentSpaceId, currentUserId]);

  const resetDemoData = useCallback(async () => {
    await repo.resetToSeed();
    await loadWorkspace('sp_general', currentUserId);
  }, [repo, loadWorkspace, currentUserId]);

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      await repo.markNotificationRead(notificationId);
      const items = await repo.listNotifications(currentUserId);
      setNotifications(items);
    },
    [repo, currentUserId],
  );

  const markAllNotificationsRead = useCallback(async () => {
    await repo.markAllNotificationsRead(currentUserId);
    const items = await repo.listNotifications(currentUserId);
    setNotifications(items);
  }, [repo, currentUserId]);

  const currentUser = useMemo(
    () => users.find((u) => u.id === currentUserId) ?? users[0] ?? null,
    [users, currentUserId],
  );

  const currentSpace = useMemo(
    () => spaces.find((s) => s.id === currentSpaceId) ?? spaces[0] ?? null,
    [spaces, currentSpaceId],
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      repo,
      ready,
      users,
      currentUser,
      setCurrentUserId,
      spaces,
      currentSpace,
      setCurrentSpaceId,
      workItemTypes,
      notifications,
      unreadCount,
      dataVersion,
      refreshWorkspace,
      resetDemoData,
      markNotificationRead,
      markAllNotificationsRead,
    }),
    [
      repo,
      ready,
      users,
      currentUser,
      setCurrentUserId,
      spaces,
      currentSpace,
      setCurrentSpaceId,
      workItemTypes,
      notifications,
      unreadCount,
      dataVersion,
      refreshWorkspace,
      resetDemoData,
      markNotificationRead,
      markAllNotificationsRead,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用');
  return ctx;
}
