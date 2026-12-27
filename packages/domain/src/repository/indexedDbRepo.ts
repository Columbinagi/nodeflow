import { openDB, type IDBPDatabase } from 'idb';
import { executeViewQuery, type ViewQueryResult } from '../engine/viewQueryEngine.js';
import type { AuditLog, Comment, Notification } from '../types/audit.js';
import type { FieldDef } from '../types/field.js';
import type {
  SubtaskInstance,
  WorkItemInstance,
} from '../types/instance.js';
import type { FormLayout } from '../types/layout.js';
import type {
  InstanceRoleMember,
  PermissionPolicy,
  RoleDef,
  User,
} from '../types/role.js';
import type { Space, WorkItemType } from '../types/space.js';
import type { ViewDef, ViewQueryRequest } from '../types/view.js';
import type {
  TemplateVersion,
  WorkflowTemplate,
} from '../types/workflow.js';
import { createDefaultSeed } from '../seed/defaultSeed.js';
import type { IRepository, WorkspaceSnapshot } from './interfaces.js';

const DB_NAME = 'nodeflow_pm_db';
const DB_VERSION = 1;
const STORE_NAME = 'workspace';
const SNAPSHOT_KEY = 'snapshot_v1';

/** 持久化存储适配器（支持浏览器 IndexedDB 与 Node/Vitest 内存切换） */
export interface StorageBackend {
  getSnapshot(): Promise<WorkspaceSnapshot | undefined>;
  setSnapshot(snapshot: WorkspaceSnapshot): Promise<void>;
  clear(): Promise<void>;
}

function deepClone<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

/** 内存存储适配器（Node/Vitest 测试环境使用） */
export class MemoryStorageBackend implements StorageBackend {
  private data: WorkspaceSnapshot | undefined;

  async getSnapshot(): Promise<WorkspaceSnapshot | undefined> {
    return this.data ? deepClone(this.data) : undefined;
  }

  async setSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
    this.data = deepClone(snapshot);
  }

  async clear(): Promise<void> {
    this.data = undefined;
  }
}

/** IndexedDB 存储适配器（浏览器本地持久化） */
export class IndexedDbStorageBackend implements StorageBackend {
  private dbPromise: Promise<IDBPDatabase> | null = null;
  private readonly dbName: string;

  constructor(dbName: string = DB_NAME) {
    this.dbName = dbName;
  }

  private getDb(): Promise<IDBPDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDB(this.dbName, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        },
      });
    }
    return this.dbPromise;
  }

  async getSnapshot(): Promise<WorkspaceSnapshot | undefined> {
    const db = await this.getDb();
    const raw = (await db.get(STORE_NAME, SNAPSHOT_KEY)) as WorkspaceSnapshot | undefined;
    return raw ? deepClone(raw) : undefined;
  }

  async setSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
    const db = await this.getDb();
    await db.put(STORE_NAME, deepClone(snapshot), SNAPSHOT_KEY);
  }

  async clear(): Promise<void> {
    const db = await this.getDb();
    await db.delete(STORE_NAME, SNAPSHOT_KEY);
  }
}

function hasIndexedDb(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';
}

function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * 本地持久化仓储实现
 * 浏览器环境默认使用 IndexedDB，Node/Vitest 测试环境自动降级或显式注入 MemoryStorageBackend
 */
export class IndexedDbRepository implements IRepository {
  private readonly backend: StorageBackend;
  private readonly seedFactory: () => WorkspaceSnapshot;
  private cache: WorkspaceSnapshot | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(options?: {
    backend?: StorageBackend;
    dbName?: string;
    seedFactory?: () => WorkspaceSnapshot;
  }) {
    this.backend =
      options?.backend ??
      (hasIndexedDb()
        ? new IndexedDbStorageBackend(options?.dbName)
        : new MemoryStorageBackend());
    this.seedFactory = options?.seedFactory ?? createDefaultSeed;
  }

  async init(): Promise<void> {
    if (this.cache) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const stored = await this.backend.getSnapshot();
        const seed = this.seedFactory();
        if (
          stored &&
          Array.isArray(stored.spaces) &&
          stored.spaces.length > 0 &&
          (stored.schemaVersion ?? 1) >= seed.schemaVersion
        ) {
          this.cache = stored;
        } else {
          this.cache = seed;
          await this.backend.setSnapshot(seed);
        }
      })();
    }
    await this.initPromise;
  }

  private async ensureLoaded(): Promise<WorkspaceSnapshot> {
    if (!this.cache) {
      await this.init();
    }
    return this.cache!;
  }

  private async persist(): Promise<void> {
    if (!this.cache) return;
    await this.backend.setSnapshot(this.cache);
  }

  async listUsers(): Promise<User[]> {
    const snap = await this.ensureLoaded();
    return deepClone(snap.users);
  }

  async listSpaces(includeDeleted = false): Promise<Space[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      includeDeleted
        ? snap.spaces
        : snap.spaces.filter((s) => s.deletionState === 'active'),
    );
  }

  async getSpace(spaceId: string): Promise<Space | undefined> {
    const snap = await this.ensureLoaded();
    const found = snap.spaces.find((s) => s.id === spaceId);
    return found ? deepClone(found) : undefined;
  }

  async saveSpace(space: Space, actorId = 'u_owner'): Promise<Space> {
    const snap = await this.ensureLoaded();
    const idx = snap.spaces.findIndex((s) => s.id === space.id);
    const before = idx >= 0 ? deepClone(snap.spaces[idx]) : undefined;
    if (idx >= 0) snap.spaces[idx] = deepClone(space);
    else snap.spaces.push(deepClone(space));
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: space.id,
      actorId,
      action: before ? 'space.update' : 'space.create',
      objectType: 'space',
      objectId: space.id,
      summary: `${before ? '更新' : '创建'}空间「${space.name}」`,
      beforeJson: before,
      afterJson: space,
      source: 'ui',
      createdAt: new Date().toISOString(),
    });
    await this.persist();
    return deepClone(space);
  }

  async listWorkItemTypes(spaceId: string): Promise<WorkItemType[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      snap.workItemTypes
        .filter((t) => t.spaceId === spaceId)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    );
  }

  async getWorkItemType(typeId: string): Promise<WorkItemType | undefined> {
    const snap = await this.ensureLoaded();
    const found = snap.workItemTypes.find((t) => t.id === typeId);
    return found ? deepClone(found) : undefined;
  }

  async saveWorkItemType(type: WorkItemType, actorId = 'u_owner'): Promise<WorkItemType> {
    const snap = await this.ensureLoaded();
    const idx = snap.workItemTypes.findIndex((t) => t.id === type.id);
    const before = idx >= 0 ? deepClone(snap.workItemTypes[idx]) : undefined;
    if (idx >= 0) snap.workItemTypes[idx] = deepClone(type);
    else snap.workItemTypes.push(deepClone(type));
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: type.spaceId,
      actorId,
      action: before ? 'type.update' : 'type.create',
      objectType: 'type',
      objectId: type.id,
      summary: `${before ? '更新' : '创建'}工作项类型「${type.name}」`,
      beforeJson: before,
      afterJson: type,
      source: 'ui',
      createdAt: new Date().toISOString(),
    });
    await this.persist();
    return deepClone(type);
  }

  async listFields(typeId: string): Promise<FieldDef[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      snap.fields
        .filter((f) => f.typeId === typeId)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    );
  }

  async saveField(field: FieldDef, actorId = 'u_owner'): Promise<FieldDef> {
    const snap = await this.ensureLoaded();
    const idx = snap.fields.findIndex((f) => f.id === field.id);
    const before = idx >= 0 ? deepClone(snap.fields[idx]) : undefined;
    if (idx >= 0) snap.fields[idx] = deepClone(field);
    else snap.fields.push(deepClone(field));
    const type = snap.workItemTypes.find((t) => t.id === field.typeId);
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: type?.spaceId ?? 'unknown',
      actorId,
      action: before ? 'field.update' : 'field.create',
      objectType: 'field',
      objectId: field.id,
      summary: `${before ? '更新' : '创建'}字段「${field.label}」(${field.fieldKey})`,
      beforeJson: before,
      afterJson: field,
      source: 'ui',
      createdAt: new Date().toISOString(),
    });
    await this.persist();
    return deepClone(field);
  }

  async listLayouts(typeId: string): Promise<FormLayout[]> {
    const snap = await this.ensureLoaded();
    return deepClone(snap.layouts.filter((l) => l.typeId === typeId));
  }

  async saveLayout(layout: FormLayout, actorId = 'u_owner'): Promise<FormLayout> {
    const snap = await this.ensureLoaded();
    const idx = snap.layouts.findIndex((l) => l.id === layout.id);
    const before = idx >= 0 ? deepClone(snap.layouts[idx]) : undefined;
    if (idx >= 0) snap.layouts[idx] = deepClone(layout);
    else snap.layouts.push(deepClone(layout));
    const type = snap.workItemTypes.find((t) => t.id === layout.typeId);
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: type?.spaceId ?? 'unknown',
      actorId,
      action: before ? 'layout.update' : 'layout.create',
      objectType: 'layout',
      objectId: layout.id,
      summary: `保存表单布局 (${layout.scope})`,
      beforeJson: before,
      afterJson: layout,
      source: 'ui',
      createdAt: new Date().toISOString(),
    });
    await this.persist();
    return deepClone(layout);
  }

  async listRoles(typeId: string): Promise<RoleDef[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      snap.roles
        .filter((r) => r.typeId === typeId)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    );
  }

  async saveRole(role: RoleDef, actorId = 'u_owner'): Promise<RoleDef> {
    const snap = await this.ensureLoaded();
    const idx = snap.roles.findIndex((r) => r.id === role.id);
    const before = idx >= 0 ? deepClone(snap.roles[idx]) : undefined;
    if (idx >= 0) snap.roles[idx] = deepClone(role);
    else snap.roles.push(deepClone(role));
    const type = snap.workItemTypes.find((t) => t.id === role.typeId);
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: type?.spaceId ?? 'unknown',
      actorId,
      action: before ? 'role.update' : 'role.create',
      objectType: 'role',
      objectId: role.id,
      summary: `${before ? '更新' : '创建'}流程角色「${role.name}」(${role.roleKey})`,
      beforeJson: before,
      afterJson: role,
      source: 'ui',
      createdAt: new Date().toISOString(),
    });
    await this.persist();
    return deepClone(role);
  }

  async listInstanceRoleMembers(instanceId: string): Promise<InstanceRoleMember[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      snap.instanceRoleMembers.filter((m) => m.instanceId === instanceId),
    );
  }

  async listPermissionPolicies(spaceId: string): Promise<PermissionPolicy[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      snap.permissionPolicies.filter((p) => p.spaceId === spaceId),
    );
  }

  async listTemplates(spaceId: string, typeId?: string): Promise<WorkflowTemplate[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      snap.templates
        .filter((t) => t.spaceId === spaceId && (!typeId || t.typeId === typeId))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    );
  }

  async getTemplateVersion(versionId: string): Promise<TemplateVersion | undefined> {
    const snap = await this.ensureLoaded();
    const found = snap.templateVersions.find((v) => v.id === versionId);
    return found ? deepClone(found) : undefined;
  }

  async listTemplateVersions(templateId?: string): Promise<TemplateVersion[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      templateId
        ? snap.templateVersions.filter((v) => v.templateId === templateId)
        : snap.templateVersions,
    );
  }

  async saveTemplate(template: WorkflowTemplate, actorId = 'u_owner'): Promise<WorkflowTemplate> {
    const snap = await this.ensureLoaded();
    const idx = snap.templates.findIndex((t) => t.id === template.id);
    const before = idx >= 0 ? deepClone(snap.templates[idx]) : undefined;
    if (idx >= 0) snap.templates[idx] = deepClone(template);
    else snap.templates.push(deepClone(template));
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: template.spaceId,
      actorId,
      action: before ? 'template.update' : 'template.create',
      objectType: 'template',
      objectId: template.id,
      summary: `${before ? '更新' : '创建'}流程模板「${template.name}」`,
      beforeJson: before,
      afterJson: template,
      source: 'ui',
      createdAt: new Date().toISOString(),
    });
    await this.persist();
    return deepClone(template);
  }

  async saveTemplateVersion(version: TemplateVersion, actorId = 'u_owner'): Promise<TemplateVersion> {
    const snap = await this.ensureLoaded();
    const idx = snap.templateVersions.findIndex((v) => v.id === version.id);
    if (idx >= 0) snap.templateVersions[idx] = deepClone(version);
    else snap.templateVersions.push(deepClone(version));
    const tpl = snap.templates.find((t) => t.id === version.templateId);
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: tpl?.spaceId ?? 'unknown',
      actorId,
      action: 'template_version.publish',
      objectType: 'template',
      objectId: version.id,
      summary: `发布模板版本 v${version.versionNo}`,
      afterJson: { templateId: version.templateId, versionNo: version.versionNo },
      source: 'ui',
      createdAt: new Date().toISOString(),
    });
    await this.persist();
    return deepClone(version);
  }

  async listInstances(spaceId?: string, typeId?: string): Promise<WorkItemInstance[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      snap.instances.filter((i) => {
        if (spaceId && i.spaceId !== spaceId) return false;
        if (typeId && i.typeId !== typeId) return false;
        return true;
      }),
    );
  }

  async getInstance(instanceId: string): Promise<WorkItemInstance | undefined> {
    const snap = await this.ensureLoaded();
    const found = snap.instances.find((i) => i.id === instanceId);
    return found ? deepClone(found) : undefined;
  }

  async saveInstance(
    instance: WorkItemInstance,
    actorId = 'u_owner',
    auditSummary?: string,
  ): Promise<WorkItemInstance> {
    const snap = await this.ensureLoaded();
    const idx = snap.instances.findIndex((i) => i.id === instance.id);
    const before = idx >= 0 ? deepClone(snap.instances[idx]) : undefined;
    if (idx >= 0) snap.instances[idx] = deepClone(instance);
    else snap.instances.push(deepClone(instance));

    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: instance.spaceId,
      actorId,
      action: before ? 'instance.update' : 'instance.create',
      objectType: 'instance',
      objectId: instance.id,
      instanceId: instance.id,
      summary:
        auditSummary ?? `${before ? '更新' : '创建'}实例 ${instance.code}「${instance.title}」`,
      beforeJson: before
        ? { status: before.status, lifecycleState: before.lifecycleState, fields: before.fields }
        : undefined,
      afterJson: {
        status: instance.status,
        lifecycleState: instance.lifecycleState,
        fields: instance.fields,
      },
      source: 'ui',
      createdAt: new Date().toISOString(),
    });
    await this.persist();
    return deepClone(instance);
  }

  async softDeleteInstance(instanceId: string, actorId: string): Promise<void> {
    const snap = await this.ensureLoaded();
    const inst = snap.instances.find((i) => i.id === instanceId);
    if (!inst) return;
    inst.deletionState = 'soft_deleted';
    inst.deletedAt = new Date().toISOString();
    inst.updatedBy = actorId;
    inst.updatedAt = inst.deletedAt;
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: inst.spaceId,
      actorId,
      action: 'instance.soft_delete',
      objectType: 'instance',
      objectId: inst.id,
      instanceId: inst.id,
      summary: `移入回收站：${inst.code}「${inst.title}」`,
      source: 'ui',
      createdAt: inst.deletedAt,
    });
    await this.persist();
  }

  async restoreInstance(instanceId: string, actorId: string): Promise<void> {
    const snap = await this.ensureLoaded();
    const inst = snap.instances.find((i) => i.id === instanceId);
    if (!inst) return;
    inst.deletionState = 'active';
    inst.deletedAt = undefined;
    inst.updatedBy = actorId;
    inst.updatedAt = new Date().toISOString();
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: inst.spaceId,
      actorId,
      action: 'instance.restore',
      objectType: 'instance',
      objectId: inst.id,
      instanceId: inst.id,
      summary: `从回收站恢复：${inst.code}「${inst.title}」`,
      source: 'ui',
      createdAt: inst.updatedAt,
    });
    await this.persist();
  }

  async permanentlyDeleteInstance(instanceId: string, actorId: string): Promise<void> {
    const snap = await this.ensureLoaded();
    const idx = snap.instances.findIndex((i) => i.id === instanceId);
    // 与 softDelete / restore 保持一致：目标不存在时静默返回
    if (idx < 0) return;
    const inst = snap.instances[idx]!;
    // 彻底删除不可恢复：只允许作用于已进回收站的实例，活动实例必须先软删
    if (inst.deletionState !== 'soft_deleted') {
      throw new Error(`实例 ${inst.code} 尚未移入回收站，禁止彻底删除`);
    }

    snap.instances.splice(idx, 1);

    // 级联清理孤儿数据；审计日志为 append-only，永久保留
    snap.subtasks = snap.subtasks.filter((s) => s.instanceId !== instanceId);
    snap.comments = snap.comments.filter((c) => c.instanceId !== instanceId);
    snap.instanceRoleMembers = snap.instanceRoleMembers.filter(
      (m) => m.instanceId !== instanceId,
    );
    snap.notifications = snap.notifications.filter((n) => n.instanceId !== instanceId);

    // 清理其他实例 relation 字段中指向本实例的引用，避免残留悬挂 ID
    const relationKeys = snap.fields
      .filter((f) => f.dataType === 'relation')
      .map((f) => f.fieldKey);
    let cleanedRelationRefs = 0;
    for (const other of snap.instances) {
      for (const key of relationKeys) {
        const val = other.fields[key];
        if (typeof val === 'string') {
          if (val === instanceId) {
            delete other.fields[key];
            cleanedRelationRefs += 1;
          }
        } else if (Array.isArray(val)) {
          const ids: unknown[] = val;
          if (!ids.includes(instanceId)) continue;
          other.fields[key] = ids.filter((x) => x !== instanceId);
          cleanedRelationRefs += 1;
        }
      }
    }

    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: inst.spaceId,
      actorId,
      action: 'instance.permanent_delete',
      objectType: 'instance',
      objectId: inst.id,
      instanceId: inst.id,
      summary: `彻底删除回收站实例：${inst.code}「${inst.title}」`,
      beforeJson: { code: inst.code, title: inst.title, deletedAt: inst.deletedAt },
      source: 'ui',
      createdAt: new Date().toISOString(),
    });
    if (cleanedRelationRefs > 0) {
      snap.auditLogs.push({
        id: createId('audit'),
        spaceId: inst.spaceId,
        actorId,
        action: 'instance.permanent_delete',
        objectType: 'instance',
        objectId: inst.id,
        instanceId: inst.id,
        summary: `清理 ${cleanedRelationRefs} 处指向已彻底删除实例 ${inst.code} 的关联引用`,
        source: 'auto_engine',
        createdAt: new Date().toISOString(),
      });
    }
    await this.persist();
  }

  async queryInstances(req: ViewQueryRequest, now?: Date): Promise<ViewQueryResult> {
    const snap = await this.ensureLoaded();
    const templateVersions: Record<string, TemplateVersion> = {};
    for (const tv of snap.templateVersions) {
      templateVersions[tv.id] = tv;
    }
    const allInstancesById: Record<string, WorkItemInstance> = {};
    for (const inst of snap.instances) {
      allInstancesById[inst.id] = inst;
    }
    return executeViewQuery(
      snap.instances,
      {
        templateVersions,
        comments: snap.comments,
        allInstancesById,
        now,
      },
      req,
    );
  }

  async listSubtasks(instanceId?: string): Promise<SubtaskInstance[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      instanceId
        ? snap.subtasks.filter((s) => s.instanceId === instanceId)
        : snap.subtasks,
    );
  }

  async saveSubtask(subtask: SubtaskInstance, actorId = 'u_owner'): Promise<SubtaskInstance> {
    const snap = await this.ensureLoaded();
    const idx = snap.subtasks.findIndex((s) => s.id === subtask.id);
    const before = idx >= 0 ? deepClone(snap.subtasks[idx]) : undefined;
    if (idx >= 0) snap.subtasks[idx] = deepClone(subtask);
    else snap.subtasks.push(deepClone(subtask));
    const inst = snap.instances.find((i) => i.id === subtask.instanceId);
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: inst?.spaceId ?? 'unknown',
      actorId,
      action: before ? 'subtask.update' : 'subtask.create',
      objectType: 'subtask',
      objectId: subtask.id,
      instanceId: subtask.instanceId,
      summary: `${before ? '更新' : '创建'}子任务「${subtask.title}」(${subtask.status})`,
      beforeJson: before,
      afterJson: subtask,
      source: 'ui',
      createdAt: new Date().toISOString(),
    });
    await this.persist();
    return deepClone(subtask);
  }

  async listViews(spaceId: string, typeId: string): Promise<ViewDef[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      snap.views
        .filter((v) => v.spaceId === spaceId && v.typeId === typeId)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    );
  }

  async saveView(view: ViewDef): Promise<ViewDef> {
    const snap = await this.ensureLoaded();
    const idx = snap.views.findIndex((v) => v.id === view.id);
    if (idx >= 0) snap.views[idx] = deepClone(view);
    else snap.views.push(deepClone(view));
    await this.persist();
    return deepClone(view);
  }

  async deleteView(viewId: string): Promise<void> {
    const snap = await this.ensureLoaded();
    const idx = snap.views.findIndex((v) => v.id === viewId);
    if (idx < 0) return;
    snap.views.splice(idx, 1);
    await this.persist();
  }

  async listComments(instanceId?: string): Promise<Comment[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      (instanceId
        ? snap.comments.filter((c) => c.instanceId === instanceId)
        : snap.comments
      ).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)),
    );
  }

  async addComment(comment: Comment): Promise<Comment> {
    const snap = await this.ensureLoaded();
    snap.comments.push(deepClone(comment));
    snap.auditLogs.push({
      id: createId('audit'),
      spaceId: comment.spaceId,
      actorId: comment.authorId,
      action: 'comment.create',
      objectType: 'comment',
      objectId: comment.id,
      instanceId: comment.instanceId,
      summary: '发表评论',
      afterJson: { content: comment.content },
      source: 'ui',
      createdAt: comment.createdAt,
    });
    await this.persist();
    return deepClone(comment);
  }

  async listNotifications(recipientId?: string): Promise<Notification[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      (recipientId
        ? snap.notifications.filter((n) => n.recipientId === recipientId)
        : snap.notifications
      ).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    );
  }

  async addNotification(notification: Notification): Promise<Notification> {
    const snap = await this.ensureLoaded();
    snap.notifications.push(deepClone(notification));
    await this.persist();
    return deepClone(notification);
  }

  async markNotificationRead(notificationId: string): Promise<void> {
    const snap = await this.ensureLoaded();
    const item = snap.notifications.find((n) => n.id === notificationId);
    if (!item) return;
    item.read = true;
    await this.persist();
  }

  async markAllNotificationsRead(recipientId: string): Promise<void> {
    const snap = await this.ensureLoaded();
    for (const item of snap.notifications) {
      if (item.recipientId === recipientId) item.read = true;
    }
    await this.persist();
  }

  async listAuditLogs(spaceId?: string, instanceId?: string): Promise<AuditLog[]> {
    const snap = await this.ensureLoaded();
    return deepClone(
      snap.auditLogs
        .filter((l) => {
          if (spaceId && l.spaceId !== spaceId) return false;
          if (instanceId && l.instanceId !== instanceId) return false;
          return true;
        })
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    );
  }

  async appendAuditLog(log: AuditLog): Promise<AuditLog> {
    const snap = await this.ensureLoaded();
    snap.auditLogs.push(deepClone(log));
    await this.persist();
    return deepClone(log);
  }

  async exportSnapshot(): Promise<WorkspaceSnapshot> {
    const snap = await this.ensureLoaded();
    return deepClone({ ...snap, exportedAt: new Date().toISOString() });
  }

  async importSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
    this.cache = deepClone(snapshot);
    await this.persist();
  }

  async resetToSeed(seed?: WorkspaceSnapshot): Promise<void> {
    const fresh = seed ? deepClone(seed) : this.seedFactory();
    this.cache = fresh;
    await this.backend.clear();
    await this.backend.setSnapshot(fresh);
  }
}
