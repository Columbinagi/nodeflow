// Domain types & Zod schemas
export * from './types/common.js';
export * from './types/space.js';
export * from './types/field.js';
export * from './types/layout.js';
export * from './types/role.js';
export * from './types/workflow.js';
export * from './types/instance.js';
export * from './types/view.js';
export * from './types/audit.js';

// Core pure engines
export * from './engine/conditionEvaluator.js';
export * from './engine/layoutValidator.js';
export * from './engine/authz.js';
export * from './engine/workflowEngine.js';
export * from './engine/viewQueryEngine.js';
export * from './engine/tableExport.js';
// Admin configurator pure rules (immutable keys, optionId reconciliation, layout pre-save checks)
export * from './engine/adminRules.js';
// Template topology & FSM validator, version builder, blank factory
export * from './engine/templateValidator.js';
// Boundary parsing helpers (Zod error formatting for UI)
export * from './engine/boundary.js';

// Flow layout engine (ported from flowkit.py, zero React/DOM dependency)
export * from './flow/flowkitLayout.js';
export * from './flow/flowAdapter.js';
export {
  assignCenterY,
  buildEdgePath,
  clearCrossLayerCorridors,
  computeGlobalRun,
  detectEdgeConflicts,
  repairEdgeRuns,
  segmentIntersectsRect,
  segmentsCross,
  ssCubicSegs as routingSsCubicSegs,
  type BuiltEdgePath,
  type CrossLayerEdge,
  type CubicSeg,
  type EdgeRepairResult,
  type RoutingConflictStats,
  type RoutingEdgeInput,
  type RoutingRect,
} from './flow/edgeRouting.js';

// Repository & seed
export * from './repository/interfaces.js';
export * from './repository/snapshotSchema.js';
export * from './repository/indexedDbRepo.js';
export * from './seed/defaultSeed.js';
