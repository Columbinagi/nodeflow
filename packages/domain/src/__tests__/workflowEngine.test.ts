import { describe, expect, it } from 'vitest';
import {
  applyTemplateUpgrade,
  computeOffsetDate,
  computeTemplateUpgradeDiff,
  evaluateAutoCompleteNodes,
  evaluateGateDecision,
  evaluateNodeVisibility,
  recalculateNodeScheduleEnvelope,
  rollbackNode,
  transitionState,
  validateAndCompleteNode,
} from '../engine/workflowEngine.js';
import { createDefaultSeed } from '../seed/defaultSeed.js';
import type {
  NodeInstance,
  SubtaskInstance,
  WorkItemInstance,
} from '../types/instance.js';
import type { NodeDef, TemplateVersion } from '../types/workflow.js';

const NOW = new Date('2026-12-25T10:00:00+08:00');

function getFixture() {
  const seed = createDefaultSeed(NOW);
  const owner = seed.users.find((u) => u.id === 'u_owner')!;
  const alice = seed.users.find((u) => u.id === 'u_alice')!;
  const bob = seed.users.find((u) => u.id === 'u_bob')!;
  const delVer = seed.templateVersions.find((v) => v.id === 'tv_delivery_v1')!;
  const issVer = seed.templateVersions.find((v) => v.id === 'tv_issue_v1')!;
  return { seed, owner, alice, bob, delVer, issVer };
}

describe('workflowEngine · 8步完成管线', () => {
  it('拦截缺少必填交付物与阻塞子任务未完成', () => {
    const { seed, alice, delVer } = getFixture();
    const inst = seed.instances.find((i) => i.id === 'inst_del_1')!;
    const subtasks = seed.subtasks.filter((s) => s.instanceId === inst.id);

    // N06 存在阻塞子任务未完成 (sub_del1_1)
    const blockedRes = validateAndCompleteNode({
      instance: inst,
      templateVersion: delVer,
      nodeInstanceId: 'ni_inst_del_1_n06',
      subtasks,
      actor: alice,
      now: NOW,
    });
    expect(blockedRes.ok).toBe(false);
    expect(blockedRes.errors.some((e) => e.step === 6 && e.code === 'BLOCKING_SUBTASKS_PENDING')).toBe(true);

    // N02 必填交付物为空拦截（构造一个缺 spec_url 的实例）
    const instMissing = seed.instances.find((i) => i.id === 'inst_del_3')!;
    const instNoUrl: WorkItemInstance = {
      ...instMissing,
      fields: { ...instMissing.fields, spec_url: '' },
    };
    const missingRes = validateAndCompleteNode({
      instance: instNoUrl,
      templateVersion: delVer,
      nodeInstanceId: 'ni_inst_del_3_n02',
      subtasks: [],
      actor: alice,
      now: NOW,
    });
    expect(missingRes.ok).toBe(false);
    expect(missingRes.errors.some((e) => e.step === 5 && e.missingFieldKeys?.includes('spec_url'))).toBe(true);
  });

  it('拦截前置节点未完成与冻结实例操作', () => {
    const { seed, owner, delVer } = getFixture();
    const inst = seed.instances.find((i) => i.id === 'inst_del_1')!;

    // N09 强行设为进行中但前置 N05/N06/N08 未完成 -> 步骤 4 拦截
    const hackedInst: WorkItemInstance = {
      ...inst,
      nodeInstances: inst.nodeInstances.map((n) =>
        n.nodeDefId === 'n09' ? { ...n, runStatus: 'in_progress' } : n,
      ),
    };
    const predRes = validateAndCompleteNode({
      instance: hackedInst,
      templateVersion: delVer,
      nodeInstanceId: 'ni_inst_del_1_n09',
      subtasks: [],
      actor: owner,
      now: NOW,
    });
    expect(predRes.ok).toBe(false);
    expect(predRes.errors.some((e) => e.step === 4 && e.code === 'PREDECESSORS_INCOMPLETE')).toBe(true);

    // 已冻结实例 DEL-105 -> 步骤 2 拦截
    const frozenInst = seed.instances.find((i) => i.id === 'inst_del_5')!;
    const frozenRes = validateAndCompleteNode({
      instance: frozenInst,
      templateVersion: delVer,
      nodeInstanceId: 'ni_inst_del_5_n02',
      subtasks: [],
      actor: owner,
      now: NOW,
    });
    expect(frozenRes.ok).toBe(false);
    expect(frozenRes.errors.some((e) => e.step === 2 && e.code === 'FROZEN')).toBe(true);
  });

  it('会签（1/2 未完成 → 2/2 完成并解锁下游）与并签（1/2 即完成）', () => {
    const { seed, owner, alice, delVer } = getFixture();
    const inst3 = seed.instances.find((i) => i.id === 'inst_del_3')!;

    // 清空 N02 已确认人，从 0/2 开始测试会签
    const freshInst: WorkItemInstance = {
      ...inst3,
      nodeInstances: inst3.nodeInstances.map((n) =>
        n.nodeDefId === 'n02' ? { ...n, confirmedByIds: [] } : n,
      ),
    };

    const first = validateAndCompleteNode({
      instance: freshInst,
      templateVersion: delVer,
      nodeInstanceId: 'ni_inst_del_3_n02',
      subtasks: [],
      actor: owner,
      now: NOW,
    });
    expect(first.ok).toBe(true);
    expect(first.completedNow).toBe(false);
    expect(first.confirmedCount).toBe(1);
    expect(first.requiredConfirmCount).toBe(2);

    const second = validateAndCompleteNode({
      instance: first.updatedInstance,
      templateVersion: delVer,
      nodeInstanceId: 'ni_inst_del_3_n02',
      subtasks: [],
      actor: alice,
      now: NOW,
    });
    expect(second.ok).toBe(true);
    expect(second.completedNow).toBe(true);
    expect(second.unlockedNodeDefIds).toContain('n03');

    // 并签：同一节点改为 single_confirm 后 1 人确认即完成
    const singleVer: TemplateVersion = {
      ...delVer,
      nodes: delVer.nodes.map((n) =>
        n.id === 'n02' ? { ...n, completeMode: 'single_confirm' } : n,
      ),
    };
    const singleRes = validateAndCompleteNode({
      instance: freshInst,
      templateVersion: singleVer,
      nodeInstanceId: 'ni_inst_del_3_n02',
      subtasks: [],
      actor: owner,
      now: NOW,
    });
    expect(singleRes.ok).toBe(true);
    expect(singleRes.completedNow).toBe(true);
  });

  it('自动完成事件驱动 + 管理员强制回滚 + 级联重置下游', () => {
    const { seed, owner, alice, delVer } = getFixture();
    const baseInst = seed.instances.find((i) => i.id === 'inst_del_1')!;

    // 构造 N01~N09 全部完成、N10（auto）进行中但条件未满足
    const readyForAuto: WorkItemInstance = {
      ...baseInst,
      fields: { ...baseInst.fields, archive_check_passed: false },
      nodeInstances: baseInst.nodeInstances.map((n) => {
        if (['n01', 'n02', 'n03', 'n04', 'n05', 'n06', 'n07', 'n08', 'n09'].includes(n.nodeDefId)) {
          return { ...n, runStatus: 'completed' as const };
        }
        if (n.nodeDefId === 'n10') {
          return { ...n, runStatus: 'in_progress' as const };
        }
        return { ...n, runStatus: 'not_started' as const };
      }),
    };

    // 条件未满足 -> 不自动完成
    const notYet = evaluateAutoCompleteNodes(readyForAuto, delVer, [], { actor: owner, now: NOW });
    expect(notYet.autoCompletedNodeDefIds).toHaveLength(0);

    // 补齐条件 -> 自动完成 N10 并解锁 N11
    const metInst: WorkItemInstance = {
      ...readyForAuto,
      fields: { ...readyForAuto.fields, archive_check_passed: true },
    };
    const autoDone = evaluateAutoCompleteNodes(metInst, delVer, [], { actor: owner, now: NOW });
    expect(autoDone.autoCompletedNodeDefIds).toEqual(['n10']);
    const n11 = autoDone.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 'n11')!;
    expect(n11.runStatus).toBe('in_progress');

    // 普通用户未带 force 回滚 -> 拦截
    const normalRb = rollbackNode({
      instance: autoDone.updatedInstance,
      templateVersion: delVer,
      nodeInstanceId: 'ni_inst_del_1_n10',
      actor: alice,
      force: false,
      now: NOW,
    });
    expect(normalRb.ok).toBe(false);
    expect(normalRb.code).toBe('FORCE_ROLLBACK_REQUIRED');

    // 非管理员强制回滚 -> 拦截
    const nonAdminForce = rollbackNode({
      instance: autoDone.updatedInstance,
      templateVersion: delVer,
      nodeInstanceId: 'ni_inst_del_1_n10',
      actor: alice,
      force: true,
      now: NOW,
    });
    expect(nonAdminForce.ok).toBe(false);
    expect(nonAdminForce.code).toBe('ADMIN_REQUIRED');

    // 管理员强制回滚 -> 成功且级联重置下游 N11 为 not_started
    const adminForce = rollbackNode({
      instance: autoDone.updatedInstance,
      templateVersion: delVer,
      nodeInstanceId: 'ni_inst_del_1_n10',
      actor: owner,
      force: true,
      cascade: true,
      now: NOW,
    });
    expect(adminForce.ok).toBe(true);
    expect(adminForce.resetDownstreamNodeDefIds).toContain('n11');
    const n10After = adminForce.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 'n10')!;
    const n11After = adminForce.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 'n11')!;
    expect(n10After.runStatus).toBe('in_progress');
    expect(n11After.runStatus).toBe('not_started');
  });
});

describe('workflowEngine · FSM 状态流、排期、裁剪与模板升级', () => {
  it('状态流 FSM 合法/非法迁移、回环打回、流入归档自动置完成', () => {
    const { seed, alice, bob, issVer } = getFixture();
    const issue = seed.instances.find((i) => i.id === 'inst_iss_1')!;

    // 非法跳跃：待处理 -> 已解决归档
    const illegal = transitionState({
      instance: issue,
      templateVersion: issVer,
      targetStateId: 'st_archived',
      actor: alice,
      now: NOW,
    });
    expect(illegal.ok).toBe(false);
    expect(illegal.code).toBe('ILLEGAL_TRANSITION');

    // 合法：待处理 -> 处理中
    const toDoing = transitionState({
      instance: issue,
      templateVersion: issVer,
      targetStateId: 'st_doing',
      actor: alice,
      now: NOW,
    });
    expect(toDoing.ok).toBe(true);

    // 缺少流转必填字段 -> 拦截
    const missingForm = transitionState({
      instance: toDoing.updatedInstance,
      templateVersion: issVer,
      targetStateId: 'st_verify',
      actor: alice,
      formValues: { resolution_note: '' },
      now: NOW,
    });
    expect(missingForm.ok).toBe(false);
    expect(missingForm.missingFieldKeys).toContain('resolution_note');

    // 合法：处理中 -> 待验证
    const toVerify = transitionState({
      instance: toDoing.updatedInstance,
      templateVersion: issVer,
      targetStateId: 'st_verify',
      actor: alice,
      formValues: { resolution_note: '已完成修复并补充回归用例' },
      now: NOW,
    });
    expect(toVerify.ok).toBe(true);

    // 回环打回：待验证 -> 处理中
    const loopBack = transitionState({
      instance: toVerify.updatedInstance,
      templateVersion: issVer,
      targetStateId: 'st_doing',
      actor: bob,
      formValues: { resolution_note: '边界场景仍可复现，打回重做' },
      now: NOW,
    });
    expect(loopBack.ok).toBe(true);
    expect(loopBack.updatedInstance.status).toBe('处理中');
    expect(loopBack.updatedInstance.isCompleted).toBe(false);

    // 再次提交验证 -> 验证通过归档 -> 自动置 isCompleted=true
    const verifyAgain = transitionState({
      instance: loopBack.updatedInstance,
      templateVersion: issVer,
      targetStateId: 'st_verify',
      actor: alice,
      formValues: { resolution_note: '已修复边界问题' },
      now: NOW,
    });
    const archived = transitionState({
      instance: verifyAgain.updatedInstance,
      templateVersion: issVer,
      targetStateId: 'st_archived',
      actor: bob,
      now: NOW,
    });
    expect(archived.ok).toBe(true);
    expect(archived.updatedInstance.isCompleted).toBe(true);
    expect(archived.updatedInstance.completedAt).toBeDefined();
  });

  it('排期包络汇总 + 日历偏移（+0 天 = 当天，+1 天 = 次日）', () => {
    expect(computeOffsetDate('2026-12-25', 0, 'calendar')).toBe('2026-12-25');
    expect(computeOffsetDate('2026-12-25', 1, 'calendar')).toBe('2026-12-26');
    // 周五 + 1 工作日 = 下周一
    expect(computeOffsetDate('2026-12-25', 1, 'workday')).toBe('2026-12-28');

    const { seed } = getFixture();
    const inst = seed.instances.find((i) => i.id === 'inst_del_1')!;
    const sub: SubtaskInstance = {
      ...seed.subtasks[0]!,
      plannedStart: '2026-12-01',
      plannedEnd: '2027-01-30',
    };
    const enveloped = recalculateNodeScheduleEnvelope(inst, [sub]);
    const n06 = enveloped.nodeInstances.find((n) => n.nodeDefId === 'n06')!;
    expect(n06.plannedStart).toBe('2026-12-01');
    expect(n06.plannedEnd).toBe('2027-01-30');
    expect(enveloped.plannedEnd).toBe('2027-01-30');
  });

  it('多角色显隐默认 OR，也支持切换 AND', () => {
    const nodeOr: NodeDef = {
      id: 'nx',
      versionId: 'v1',
      nodeCode: 'NX',
      apiKey: 'nx',
      name: '条件角色节点',
      description: '',
      nodeKind: 'normal',
      isMilestone: false,
      assigneeRule: { roleIds: [], defaultUserIds: [] },
      completeMode: 'single_confirm',
      visibilityRule: {
        roleIds: ['role_pm', 'role_reviewer'],
        roleMatchMode: 'or',
      },
      allowDelete: false,
      allowDeleteRoleIds: [],
      formFields: [],
      extraDependencyNodeIds: [],
      events: [],
      presetSubtasks: [],
      columnIndex: 0,
      rowIndex: 0,
      sortOrder: 1,
    };
    expect(evaluateNodeVisibility(nodeOr, {}, ['role_pm'])).toBe(true);
    expect(evaluateNodeVisibility(nodeOr, {}, ['role_exec'])).toBe(false);

    const nodeAnd: NodeDef = {
      ...nodeOr,
      visibilityRule: { roleIds: ['role_pm', 'role_reviewer'], roleMatchMode: 'and' },
    };
    expect(evaluateNodeVisibility(nodeAnd, {}, ['role_pm'])).toBe(false);
    expect(evaluateNodeVisibility(nodeAnd, {}, ['role_pm', 'role_reviewer'])).toBe(true);
  });

  it('模板升级 Diff 默认不复活 deleted_by_user 节点且关闭字段保留历史值', () => {
    const { seed, delVer } = getFixture();
    const inst = seed.instances.find((i) => i.id === 'inst_del_1')!;

    // 手动裁剪 N03
    const prunedInst: WorkItemInstance = {
      ...inst,
      nodeInstances: inst.nodeInstances.map((n): NodeInstance =>
        n.nodeDefId === 'n03' ? { ...n, activationState: 'deleted_by_user' } : n,
      ),
    };

    // 发布 v2：新增 N13、关闭 budget_amount 字段
    const v2: TemplateVersion = {
      ...delVer,
      id: 'tv_delivery_v2',
      versionNo: 2,
      disabledFieldKeys: ['budget_amount'],
      nodes: [
        ...delVer.nodes,
        {
          ...delVer.nodes[0]!,
          id: 'n13',
          versionId: 'tv_delivery_v2',
          nodeCode: 'N13',
          apiKey: 'post_review',
          name: '半年回访',
          nodeKind: 'normal',
        },
      ],
    };

    const diff = computeTemplateUpgradeDiff(prunedInst, delVer, v2);
    expect(diff.addedNodes.map((n) => n.nodeDefId)).toEqual(['n13']);
    expect(diff.manuallyDeletedNodesPreserved.map((n) => n.nodeDefId)).toEqual(['n03']);
    expect(diff.disabledFieldsWithValues.map((f) => f.fieldKey)).toEqual(['budget_amount']);

    // 默认升级：不复活 N03，保留 budget_amount 值并标入 archivedFieldKeys
    const upgraded = applyTemplateUpgrade(prunedInst, delVer, v2, { now: NOW });
    const n03After = upgraded.nodeInstances.find((n) => n.nodeDefId === 'n03')!;
    expect(n03After.activationState).toBe('deleted_by_user');
    expect(upgraded.fields.budget_amount).toBe(12.5);
    expect(upgraded.archivedFieldKeys).toContain('budget_amount');
    expect(upgraded.nodeInstances.some((n) => n.nodeDefId === 'n13')).toBe(true);

    // 显式 resetManualPruning: true 才复活
    const upgradedReset = applyTemplateUpgrade(prunedInst, delVer, v2, {
      resetManualPruning: true,
      now: NOW,
    });
    expect(upgradedReset.nodeInstances.find((n) => n.nodeDefId === 'n03')!.activationState).toBe('active');
  });
});

describe('workflowEngine · T1.1b 阶段门把关与 21 节点标准模板校验', () => {
  it('内置 21 节点技术工作流模板结构完整（3 Stage · 16 执行 + 5 阶段门 · D01–D11）', () => {
    const { seed } = getFixture();
    const techVer = seed.templateVersions.find((v) => v.id === 'tv_tech_v1');
    expect(techVer).toBeDefined();
    expect(techVer!.stages).toHaveLength(3);
    expect(techVer!.deliverables).toHaveLength(11);
    expect(techVer!.deliverables.map((d) => d.code)).toEqual([
      'D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10', 'D11',
    ]);
    expect(techVer!.nodes).toHaveLength(21);
    const execNodes = techVer!.nodes.filter((n) => n.nodeKind === 'execution');
    const gateNodes = techVer!.nodes.filter((n) => n.nodeKind === 'gate');
    expect(execNodes).toHaveLength(16);
    expect(gateNodes).toHaveLength(5);
    expect(gateNodes.map((g) => g.nodeCode)).toEqual(['G1', 'G2', 'G3', 'G4', 'G5']);
    for (const gate of gateNodes) {
      expect(gate.gatePolicy).toBeDefined();
      expect(gate.gatePolicy!.rejectRule.rejectHint.length).toBeGreaterThan(0);
    }
    expect(techVer!.edges).toHaveLength(20);
  });

  it('阶段门缺失上游评审交付物时拦截（MISSING_REVIEW_DELIVERABLES）', () => {
    const { seed, owner } = getFixture();
    const techVer = seed.templateVersions.find((v) => v.id === 'tv_tech_v1')!;
    const tech2 = seed.instances.find((i) => i.id === 'inst_tech_2')!;
    const missingD01: WorkItemInstance = {
      ...tech2,
      fields: { ...tech2.fields, d01_customer_req: '' },
    };

    const res = evaluateGateDecision({
      instance: missingD01,
      templateVersion: techVer,
      nodeInstanceId: 'ni_inst_tech_2_g1',
      decision: 'passed',
      actor: owner,
      now: NOW,
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('MISSING_REVIEW_DELIVERABLES');
    expect(res.missingDeliverableIds).toContain('d01');
    expect(res.missingFieldKeys).toContain('d01_customer_req');
  });

  it('阶段门单审通过解锁下游 + G3 过门自动冻结 D04 评审字段', () => {
    const { seed, owner } = getFixture();
    const techVer = seed.templateVersions.find((v) => v.id === 'tv_tech_v1')!;
    const tech2 = seed.instances.find((i) => i.id === 'inst_tech_2')!;

    // G1 通过放行 -> 解锁 S1-N02
    const g1Pass = evaluateGateDecision({
      instance: tech2,
      templateVersion: techVer,
      nodeInstanceId: 'ni_inst_tech_2_g1',
      decision: 'passed',
      actor: owner,
      comment: '需求齐备，同意冻结。',
      now: NOW,
    });
    expect(g1Pass.ok).toBe(true);
    expect(g1Pass.gateDecision).toBe('passed');
    expect(g1Pass.unlockedNodeDefIds).toEqual(['s1_n02']);
    const g1Node = g1Pass.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 'g1')!;
    expect(g1Node.gateDecision).toBe('passed');
    expect(g1Node.gateRecords).toHaveLength(1);
    expect(g1Node.gateRecords[0]!.decision).toBe('passed');

    // G3 过门后 freezeReviewedFieldsOnPass: true 自动锁定 d04_tech_spec
    const tech3 = seed.instances.find((i) => i.id === 'inst_tech_3')!;
    const readyG3: WorkItemInstance = {
      ...tech3,
      lockedFieldKeys: [],
      nodeInstances: tech3.nodeInstances.map((n) => {
        if (n.nodeDefId === 'g3') return { ...n, runStatus: 'in_progress', gateDecision: 'pending', gateRecords: [] };
        if (['s2_n03', 's2_n04', 'g4', 's2_n05', 's2_n06', 'g5'].includes(n.nodeDefId)) {
          return { ...n, runStatus: 'not_started' };
        }
        return n;
      }),
    };
    const g3Pass = evaluateGateDecision({
      instance: readyG3,
      templateVersion: techVer,
      nodeInstanceId: 'ni_inst_tech_3_g3',
      decision: 'passed',
      actor: owner,
      comment: '任务书签认完成，锁定基线。',
      now: NOW,
    });
    expect(g3Pass.ok).toBe(true);
    expect(g3Pass.updatedInstance.lockedFieldKeys).toContain('d04_tech_spec');
    expect(g3Pass.unlockedNodeDefIds).toEqual(['s2_n03']);
  });

  it('G5 多人会签阶段门：1/2 保持 pending → 2/2 过门放行解锁 S3-N01', () => {
    const { seed, owner, bob } = getFixture();
    const techVer = seed.templateVersions.find((v) => v.id === 'tv_tech_v1')!;
    const tech3 = seed.instances.find((i) => i.id === 'inst_tech_3')!;

    // 从 0/2 开始测
    const freshG5: WorkItemInstance = {
      ...tech3,
      nodeInstances: tech3.nodeInstances.map((n) =>
        n.nodeDefId === 'g5' ? { ...n, confirmedByIds: [], gateDecision: 'pending' } : n,
      ),
    };

    const vote1 = evaluateGateDecision({
      instance: freshG5,
      templateVersion: techVer,
      nodeInstanceId: 'ni_inst_tech_3_g5',
      decision: 'passed',
      actor: owner,
      now: NOW,
    });
    expect(vote1.ok).toBe(true);
    expect(vote1.gateDecision).toBe('pending');
    expect(vote1.confirmedCount).toBe(1);
    expect(vote1.requiredConfirmCount).toBe(2);
    expect(vote1.unlockedNodeDefIds).toHaveLength(0);

    const vote2 = evaluateGateDecision({
      instance: vote1.updatedInstance,
      templateVersion: techVer,
      nodeInstanceId: 'ni_inst_tech_3_g5',
      decision: 'passed',
      actor: bob,
      comment: '图纸与 DFMEA 复核通过。',
      now: NOW,
    });
    expect(vote2.ok).toBe(true);
    expect(vote2.gateDecision).toBe('passed');
    expect(vote2.unlockedNodeDefIds).toEqual(['s3_n01']);
    expect(vote2.updatedInstance.lockedFieldKeys).toContain('d08_output_pack');
  });

  it('阶段门未通过：缺少意见拦截；填意见后阻断下游并自动退回上游节点', () => {
    const { seed, owner } = getFixture();
    const techVer = seed.templateVersions.find((v) => v.id === 'tv_tech_v1')!;
    const tech2 = seed.instances.find((i) => i.id === 'inst_tech_2')!;

    // 无意见拦截
    const noComment = evaluateGateDecision({
      instance: tech2,
      templateVersion: techVer,
      nodeInstanceId: 'ni_inst_tech_2_g1',
      decision: 'rejected',
      actor: owner,
      comment: '   ',
      now: NOW,
    });
    expect(noComment.ok).toBe(false);
    expect(noComment.code).toBe('REJECT_COMMENT_REQUIRED');

    // G1 未通过 -> 退回 S1-N01，绝对不解锁 S1-N02
    const rejG1 = evaluateGateDecision({
      instance: tech2,
      templateVersion: techVer,
      nodeInstanceId: 'ni_inst_tech_2_g1',
      decision: 'rejected',
      actor: owner,
      comment: '缺少防护等级与安装尺寸公差，退回澄清。',
      now: NOW,
    });
    expect(rejG1.ok).toBe(true);
    expect(rejG1.gateDecision).toBe('rejected');
    expect(rejG1.returnedToNodeDefId).toBe('s1_n01');
    expect(rejG1.unlockedNodeDefIds).toHaveLength(0);
    const s1n01 = rejG1.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 's1_n01')!;
    const g1 = rejG1.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 'g1')!;
    const s1n02 = rejG1.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 's1_n02')!;
    expect(s1n01.runStatus).toBe('in_progress');
    expect(g1.runStatus).toBe('not_started');
    expect(g1.gateDecision).toBe('rejected');
    expect(g1.gateRecords).toHaveLength(1);
    expect(s1n02.runStatus).toBe('not_started');
    expect(rejG1.updatedInstance.status).toContain('提交客户需求清单');
    expect(rejG1.updatedInstance.currentAssigneeIds).toEqual(['u_owner']);
  });

  it('stay_and_revise 模式阶段门未通过时留在本门并清空本轮已会签确认', () => {
    const { seed, owner, delVer } = getFixture();
    const del1 = seed.instances.find((i) => i.id === 'inst_del_1')!;
    // N09 配置了 stay_and_revise
    const atN09: WorkItemInstance = {
      ...del1,
      nodeInstances: del1.nodeInstances.map((n) => {
        if (['n01', 'n02', 'n03', 'n04', 'n05', 'n06', 'n07', 'n08'].includes(n.nodeDefId)) {
          return { ...n, runStatus: 'completed' };
        }
        if (n.nodeDefId === 'n09') {
          return { ...n, runStatus: 'in_progress', confirmedByIds: ['u_owner'], gateDecision: 'pending' };
        }
        return { ...n, runStatus: 'not_started' };
      }),
    };

    const res = evaluateGateDecision({
      instance: atN09,
      templateVersion: delVer,
      nodeInstanceId: 'ni_inst_del_1_n09',
      decision: 'rejected',
      actor: owner,
      comment: '验收文档缺测试数据截图，补齐后重新签认。',
      now: NOW,
    });
    expect(res.ok).toBe(true);
    expect(res.gateDecision).toBe('rejected');
    expect(res.returnedToNodeDefId).toBeUndefined();
    expect(res.unlockedNodeDefIds).toHaveLength(0);
    const n09 = res.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 'n09')!;
    const n10 = res.updatedInstance.nodeInstances.find((n) => n.nodeDefId === 'n10')!;
    expect(n09.runStatus).toBe('in_progress');
    expect(n09.gateDecision).toBe('rejected');
    expect(n09.confirmedByIds).toEqual([]);
    expect(n09.gateRecords).toHaveLength(1);
    expect(n10.runStatus).toBe('not_started');
  });

  it('非阶段门节点调用 evaluateGateDecision 返回 NOT_A_GATE_NODE', () => {
    const { seed, owner } = getFixture();
    const techVer = seed.templateVersions.find((v) => v.id === 'tv_tech_v1')!;
    const tech1 = seed.instances.find((i) => i.id === 'inst_tech_1')!;
    const res = evaluateGateDecision({
      instance: tech1,
      templateVersion: techVer,
      nodeInstanceId: 'ni_inst_tech_1_s2_n01',
      decision: 'passed',
      actor: owner,
      now: NOW,
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('NOT_A_GATE_NODE');
  });
});
