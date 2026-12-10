// 核心资产模型的对外入口。仓库内的其他层只从这里导入，避免依赖内部模块结构。
export type * from './generated/types.js';
export { canonicalJson, contentDigest } from './digest.js';
export { createAssetId, createUlidGenerator, isValidAssetId, type UlidSource } from './ids.js';
export { compareText, printable, type Issue, type IssueCode, type Severity } from './issues.js';
export { ASSET_KINDS, KIND_INFO, kindOfId, schemaIdOf, SUPPORTED_SCHEMA_VERSION, type AssetKind } from './kinds.js';
export { LIMITS } from './limits.js';
export { formatOfPath, parseAssetBytes, type AssetFormat } from './parse.js';
export { listReferences } from './references.js';
export { countsAsPassed, deriveExecutionStatus } from './status.js';
export { indexAssets, validateAssets, type ArtifactInspection, type AssetEntry, type AssetScan, type ValidationReport } from './validate.js';
export type { ValidDocument } from './collection.js';

export { LEDGER_MAX_BYTES, prepareLedger } from './defect-ledger.js';
