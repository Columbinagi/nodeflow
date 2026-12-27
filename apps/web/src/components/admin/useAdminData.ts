import { useCallback, useEffect, useState } from 'react';
import {
  sortRecycleInstances,
  type FieldDef,
  type FormLayout,
  type RoleDef,
  type Space,
  type TemplateVersion,
  type User,
  type WorkflowTemplate,
  type WorkItemInstance,
  type WorkItemType,
} from '@nodeflow/domain';
import { useApp } from '../../context/AppContext';

const EMPTY_FIELDS: FieldDef[] = [];
const EMPTY_LAYOUTS: FormLayout[] = [];
const EMPTY_ROLES: RoleDef[] = [];
const EMPTY_TEMPLATES: WorkflowTemplate[] = [];
const EMPTY_VERSIONS: TemplateVersion[] = [];

interface AdminSnapshot {
  space: Space | null;
  types: WorkItemType[];
  users: User[];
  fields: Record<string, FieldDef[]>;
  layouts: Record<string, FormLayout[]>;
  roles: Record<string, RoleDef[]>;
  templates: Record<string, WorkflowTemplate[]>;
  templateVersions: Record<string, TemplateVersion[]>;
  deletedInstances: WorkItemInstance[];
}

export interface AdminData extends AdminSnapshot {
  /** 是否已完成过至少一次加载（完成前才展示占位，之后重载期间沿用上一份数据） */
  initialized: boolean;
  /** 是否正在拉取当前「空间 + 数据版本」的数据 */
  loading: boolean;
  error: string | null;
  fieldsOf: (typeId: string) => FieldDef[];
  layoutsOf: (typeId: string) => FormLayout[];
  rolesOf: (typeId: string) => RoleDef[];
  templatesOf: (typeId: string) => WorkflowTemplate[];
  versionsOf: (templateId: string) => TemplateVersion[];
}

const EMPTY_DATA: AdminData = {
  space: null,
  types: [],
  users: [],
  fields: {},
  layouts: {},
  roles: {},
  templates: {},
  templateVersions: {},
  deletedInstances: [],
  initialized: false,
  loading: true,
  error: null,
  fieldsOf: () => EMPTY_FIELDS,
  layoutsOf: () => EMPTY_LAYOUTS,
  rolesOf: () => EMPTY_ROLES,
  templatesOf: () => EMPTY_TEMPLATES,
  versionsOf: () => EMPTY_VERSIONS,
};

/**
 * 后台配置中心的唯一数据来源：按「当前空间 + 数据版本」从仓储整体拉取。
 * 任何写操作后 dataVersion 自增触发重载，面板不持有第二份业务状态。
 * 采用 stale-while-revalidate：重载期间继续提供上一份数据，
 * 避免面板因数据短暂为空而被卸载、丢失尚未保存的草稿。
 */
export function useAdminData(spaceId: string, dataVersion: number): AdminData {
  const { repo } = useApp();
  const key = `${spaceId}#${dataVersion}`;
  const [loaded, setLoaded] = useState<{ key: string; data: AdminSnapshot } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [spaces, types, users, instances, allTemplates] = await Promise.all([
          repo.listSpaces(),
          repo.listWorkItemTypes(spaceId),
          repo.listUsers(),
          repo.listInstances(spaceId),
          repo.listTemplates(spaceId),
        ]);
        const perType = await Promise.all(
          types.map(async (type) => {
            const [fields, layouts, roles] = await Promise.all([
              repo.listFields(type.id),
              repo.listLayouts(type.id),
              repo.listRoles(type.id),
            ]);
            return { typeId: type.id, fields, layouts, roles };
          }),
        );
        const perTemplate = await Promise.all(
          allTemplates.map(async (tpl) => {
            const versions = await repo.listTemplateVersions(tpl.id);
            return {
              templateId: tpl.id,
              versions: [...versions].sort((a, b) => b.versionNo - a.versionNo),
            };
          }),
        );
        if (!active) return;

        const fields: Record<string, FieldDef[]> = {};
        const layouts: Record<string, FormLayout[]> = {};
        const roles: Record<string, RoleDef[]> = {};
        for (const item of perType) {
          fields[item.typeId] = item.fields;
          layouts[item.typeId] = item.layouts;
          roles[item.typeId] = item.roles;
        }
        const templates: Record<string, WorkflowTemplate[]> = {};
        for (const tpl of allTemplates) {
          const list = templates[tpl.typeId] ?? [];
          list.push(tpl);
          templates[tpl.typeId] = list;
        }
        for (const list of Object.values(templates)) {
          list.sort((a, b) => a.sortOrder - b.sortOrder);
        }
        const templateVersions: Record<string, TemplateVersion[]> = {};
        for (const item of perTemplate) {
          templateVersions[item.templateId] = item.versions;
        }
        setLoaded({
          key,
          data: {
            space: spaces.find((s) => s.id === spaceId) ?? null,
            types,
            users,
            fields,
            layouts,
            roles,
            templates,
            templateVersions,
            deletedInstances: sortRecycleInstances(
              instances.filter((i) => i.deletionState === 'soft_deleted'),
            ),
          },
        });
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : '加载后台配置失败');
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [repo, spaceId, dataVersion, key]);

  const snapshot = loaded?.data ?? null;

  const fieldsOf = useCallback((typeId: string) => snapshot?.fields[typeId] ?? EMPTY_FIELDS, [snapshot]);
  const layoutsOf = useCallback((typeId: string) => snapshot?.layouts[typeId] ?? EMPTY_LAYOUTS, [snapshot]);
  const rolesOf = useCallback((typeId: string) => snapshot?.roles[typeId] ?? EMPTY_ROLES, [snapshot]);
  const templatesOf = useCallback(
    (typeId: string) => snapshot?.templates[typeId] ?? EMPTY_TEMPLATES,
    [snapshot],
  );
  const versionsOf = useCallback(
    (templateId: string) => snapshot?.templateVersions[templateId] ?? EMPTY_VERSIONS,
    [snapshot],
  );

  return {
    space: snapshot?.space ?? EMPTY_DATA.space,
    types: snapshot?.types ?? EMPTY_DATA.types,
    users: snapshot?.users ?? EMPTY_DATA.users,
    fields: snapshot?.fields ?? EMPTY_DATA.fields,
    layouts: snapshot?.layouts ?? EMPTY_DATA.layouts,
    roles: snapshot?.roles ?? EMPTY_DATA.roles,
    templates: snapshot?.templates ?? EMPTY_DATA.templates,
    templateVersions: snapshot?.templateVersions ?? EMPTY_DATA.templateVersions,
    deletedInstances: snapshot?.deletedInstances ?? EMPTY_DATA.deletedInstances,
    initialized: loaded !== null,
    loading: loaded?.key !== key && error === null,
    error,
    fieldsOf,
    layoutsOf,
    rolesOf,
    templatesOf,
    versionsOf,
  };
}
