/** 资产文档种类。与 schemas/*.schema.json 的 title 一一对应。 */
export const ASSET_KINDS = [
  'Requirement',
  'AcceptanceCriterion',
  'TestCase',
  'QualityGatePolicy',
  'TestRun',
  'ExecutionRecord',
  'Evidence',
  'Defect',
] as const;

export type AssetKind = (typeof ASSET_KINDS)[number];

/** 资产性质：规范类带审核；事实记录只记录客观事实；缺陷有自己的生命周期。 */
export type AssetCategory = 'normative' | 'record' | 'defect';

export interface KindInfo {
  readonly kind: AssetKind;
  /** Schema 文件名与 $id 中的名称。 */
  readonly schemaName: string;
  readonly idPrefix: string;
  readonly category: AssetCategory;
  /** 是否带内容修订号 version。 */
  readonly versioned: boolean;
}

/** 当前支持的 schemaVersion。读到其他版本时报错，不猜测格式。 */
export const SUPPORTED_SCHEMA_VERSION = 1;

export const KIND_INFO: Readonly<Record<AssetKind, KindInfo>> = {
  Requirement: { kind: 'Requirement', schemaName: 'requirement', idPrefix: 'req', category: 'normative', versioned: true },
  AcceptanceCriterion: {
    kind: 'AcceptanceCriterion',
    schemaName: 'acceptance-criterion',
    idPrefix: 'ac',
    category: 'normative',
    versioned: true,
  },
  TestCase: { kind: 'TestCase', schemaName: 'test-case', idPrefix: 'tc', category: 'normative', versioned: true },
  QualityGatePolicy: {
    kind: 'QualityGatePolicy',
    schemaName: 'quality-gate-policy',
    idPrefix: 'gate',
    category: 'normative',
    versioned: true,
  },
  TestRun: { kind: 'TestRun', schemaName: 'test-run', idPrefix: 'run', category: 'record', versioned: false },
  ExecutionRecord: { kind: 'ExecutionRecord', schemaName: 'execution-record', idPrefix: 'exe', category: 'record', versioned: false },
  Evidence: { kind: 'Evidence', schemaName: 'evidence', idPrefix: 'ev', category: 'record', versioned: false },
  Defect: { kind: 'Defect', schemaName: 'defect', idPrefix: 'def', category: 'defect', versioned: true },
};

export function isAssetKind(value: unknown): value is AssetKind {
  return typeof value === 'string' && (ASSET_KINDS as readonly string[]).includes(value);
}

export function schemaIdOf(kind: AssetKind, schemaVersion: number = SUPPORTED_SCHEMA_VERSION): string {
  return `urn:ai-testops:schema:${KIND_INFO[kind].schemaName}:${schemaVersion}`;
}

/** 根据 ID 前缀判断种类；前缀未知时返回 undefined。 */
export function kindOfId(id: string): AssetKind | undefined {
  const prefix = id.slice(0, id.indexOf('-'));
  return ASSET_KINDS.find((k) => KIND_INFO[k].idPrefix === prefix);
}
