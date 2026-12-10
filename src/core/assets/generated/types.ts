// 本文件由 npm run gen:assets 从 schemas/*.schema.json 生成，禁止手工修改。
// Schema 是唯一事实来源；修改 Schema 后重新生成，单元测试会检查两者一致。
/**
 * 任意一种资产文档。
 */
export type AssetDocument =
  AcceptanceCriterion | Defect | Evidence | ExecutionRecord | QualityGatePolicy | Requirement | TestCase | TestRun;
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "acceptanceCriterionId".
 */
export type AcceptanceCriterionId = string;
/**
 * 内容修订号，从 1 开始。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "version".
 */
export type Version = number;
/**
 * 局部标识：小写字母、数字和单个连字符，用于步骤、规则、配置、项目等。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "slug".
 */
export type Slug = string;
/**
 * 任意资产的 ID，用于引用。具体种类由前缀决定。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "assetId".
 */
export type AssetId = string;
/**
 * sha256: 加 64 位小写十六进制。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "digest".
 */
export type Digest = string;
/**
 * 单行文本，不含控制字符。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "shortText".
 */
export type ShortText = string;
/**
 * 多行文本，允许换行和制表符，不含其他控制字符。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "text".
 */
export type Text = string;
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "priority".
 */
export type Priority = 'critical' | 'high' | 'medium' | 'low';
/**
 * @maxItems 50
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "labels".
 */
export type Labels = string[];
/**
 * 外部地址，只做格式检查，产品不会访问。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "uri".
 */
export type Uri = string;
/**
 * @maxItems 50
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "links".
 */
export type Links = ExternalLink[];
/**
 * 带时区的 RFC 3339 日期时间。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "timestamp".
 */
export type Timestamp = string;
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "defectId".
 */
export type DefectId = string;
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "severity".
 */
export type Severity = 'critical' | 'major' | 'minor' | 'trivial';
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "evidenceId".
 */
export type EvidenceId = string;
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "evidenceType".
 */
export type EvidenceType = 'screenshot' | 'video' | 'trace' | 'log' | 'network' | 'dom-snapshot' | 'report' | 'other';
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "executionRecordId".
 */
export type ExecutionRecordId = string;
/**
 * 执行记录的最终状态。只有 Passed 计为通过。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "testStatus".
 */
export type TestStatus = 'Passed' | 'Failed' | 'Error' | 'Blocked' | 'Skipped' | 'Not Run' | 'Flaky';
/**
 * 单次尝试的状态。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "attemptStatus".
 */
export type AttemptStatus = 'Passed' | 'Failed' | 'Error' | 'Blocked' | 'Skipped';
/**
 * 步骤状态。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "stepStatus".
 */
export type StepStatus = 'Passed' | 'Failed' | 'Error' | 'Blocked' | 'Skipped' | 'Not Run';
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "qualityGatePolicyId".
 */
export type QualityGatePolicyId = string;
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "rule".
 */
export type QualityGateRule =
  | QualityGateRuleCasesPassed
  | QualityGateRuleRequirementsCovered
  | QualityGateRuleStatusLimit
  | QualityGateRuleNoOpenDefects
  | QualityGateRuleRequiredEvidence;
/**
 * @minItems 1
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "priorities".
 */
export type Priorities = [Priority, ...Priority[]];
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "testType".
 */
export type TestType = 'ui' | 'api' | 'e2e' | 'manual';
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "requirementId".
 */
export type RequirementId = string;
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "testCaseId".
 */
export type TestCaseId = string;
/**
 * run- 加 26 位小写 Crockford Base32 ULID。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "testRunId".
 */
export type TestRunId = string;

/**
 * 仅用于让类型生成器输出全部定义，业务代码不要使用。
 */
export interface GeneratedTypeIndex {
  document?: AssetDocument;
}
/**
 * 验收标准。规范类资产，引用它所属的需求。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "AcceptanceCriterion".
 */
export interface AcceptanceCriterion {
  schemaVersion: 1;
  kind: 'AcceptanceCriterion';
  id: AcceptanceCriterionId;
  version: Version;
  project?: Slug;
  requirement: Ref;
  title: ShortText;
  statement: Text;
  priority?: Priority;
  verification?: 'automated' | 'manual' | 'either';
  labels?: Labels;
  links?: Links;
  origin: Origin;
  review: Review;
}
/**
 * 结构化引用。只写 id 时指向最新版本。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "ref".
 */
export interface Ref {
  id: AssetId;
  version?: Version;
  digest?: Digest;
}
/**
 * 指向外部系统或其他项目的关联，产品不解析、不访问。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "externalLink".
 */
export interface ExternalLink {
  system: Slug;
  key?: ShortText;
  uri?: Uri;
  title?: ShortText;
}
/**
 * 规范类资产的来源。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "origin".
 */
export interface Origin {
  method: 'manual' | 'ai-generated' | 'imported';
  createdBy: Actor;
  createdAt: Timestamp;
  importedFrom?: ExternalLink;
}
/**
 * 参与者：人、AI 或确定性程序。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "actor".
 */
export interface Actor {
  type: 'human' | 'ai' | 'program';
  id: ShortText;
  name?: ShortText;
  tool?: ShortText;
  model?: ShortText;
}
/**
 * 规范类资产的审核状态。审核信息不计入内容摘要。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "review".
 */
export interface Review {
  status: 'draft' | 'in-review' | 'approved' | 'rejected' | 'deprecated';
  approval?: Approval;
  note?: Text;
}
/**
 * 批准记录。批准人必须是人类；这是文件中的声明，不等同于身份认证。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "approval".
 */
export interface Approval {
  by: HumanActor;
  at: Timestamp;
  scope: 'single' | 'batch';
  batchId?: Slug;
  note?: Text;
}
/**
 * 必须是人类的参与者，用于批准与确认。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "humanActor".
 */
export interface HumanActor {
  type: 'human';
  id: ShortText;
  name?: ShortText;
}
/**
 * 缺陷。有自己的处理生命周期和内容版本；AI 的分析结论只能以未确认的分析条目存在。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "Defect".
 */
export interface Defect {
  schemaVersion: 1;
  kind: 'Defect';
  id: DefectId;
  version: Version;
  project?: Slug;
  title: ShortText;
  description?: Text;
  severity: Severity;
  status: 'open' | 'confirmed' | 'in-progress' | 'fixed' | 'verified' | 'closed' | 'rejected' | 'duplicate';
  reportedBy: Actor;
  reportedAt: Timestamp;
  reproduction: {
    /**
     * @minItems 1
     * @maxItems 200
     */
    steps: [Text, ...Text[]];
    expected: Text;
    actual: Text;
  };
  /**
   * @maxItems 200
   */
  foundIn?: DefectExecutionLink[];
  /**
   * @maxItems 500
   */
  evidence?: RecordRef[];
  testCase?: Ref;
  requirement?: Ref;
  environment?: ShortText;
  /**
   * @maxItems 100
   */
  analysis?: DefectAnalysis[];
  fix?: {
    version?: ShortText;
    revision?: ShortText;
  };
  verification?: DefectExecutionLink;
  duplicateOf?: RecordRef;
  labels?: Labels;
  links?: Links;
}
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "executionLink".
 */
export interface DefectExecutionLink {
  run: RecordRef;
  execution: RecordRef;
}
/**
 * 对事实记录或缺陷的引用。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "recordRef".
 */
export interface RecordRef {
  id: AssetId;
}
/**
 * 分析条目。只有人类参与者可以把分析标为已确认。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "analysis".
 */
export interface DefectAnalysis {
  by: Actor;
  at: Timestamp;
  content: Text;
  confidence?: 'low' | 'medium' | 'high';
  confirmed: boolean;
}
/**
 * 证据元数据。证据文件本身位于运行目录的 artifacts/ 下；写入、摘要计算与脱敏由证据能力实现。事实记录，不带审核状态。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "Evidence".
 */
export interface Evidence {
  schemaVersion: 1;
  kind: 'Evidence';
  id: EvidenceId;
  project?: Slug;
  run: RecordRef;
  execution?: RecordRef;
  attempt?: number;
  step?: Slug;
  assertion?: Slug;
  type: EvidenceType;
  /**
   * raw 原始采集；derived 程序加工；ai-generated AI 生成，不能当作原始证据。
   */
  nature: 'raw' | 'derived' | 'ai-generated';
  description?: Text;
  createdAt: Timestamp;
  recordedBy: Actor;
  location: {
    /**
     * 相对运行目录的位置，必须位于 artifacts/ 下；不允许绝对路径、..、反斜杠和以 . 开头的路径段。
     */
    path: string;
  };
  mediaType: string;
  size: number;
  digest: Digest;
  redaction: {
    status: 'not-required' | 'redacted' | 'unredacted' | 'pending';
    method?: ShortText;
  };
  classification: 'public' | 'internal' | 'confidential' | 'restricted';
  retainUntil?: Timestamp;
}
/**
 * 执行记录：一个用例在一次运行中、一个配置下的执行，包含全部尝试、步骤与断言。事实记录，不带审核状态。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "ExecutionRecord".
 */
export interface ExecutionRecord {
  schemaVersion: 1;
  kind: 'ExecutionRecord';
  id: ExecutionRecordId;
  project?: Slug;
  run: RecordRef;
  testCase: PinnedRef;
  configuration: Slug;
  status: TestStatus;
  reason?: Reason;
  executedBy: Actor;
  recordedAt: Timestamp;
  startedAt?: Timestamp;
  finishedAt?: Timestamp;
  /**
   * @maxItems 20
   */
  attempts: ExecutionAttempt[];
}
/**
 * 固定引用：执行时真实使用的版本与内容摘要。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "pinnedRef".
 */
export interface PinnedRef {
  id: AssetId;
  version: Version;
  digest: Digest;
}
/**
 * 阻塞、跳过、未执行、出错或中止的原因。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "reason".
 */
export interface Reason {
  category: Slug;
  message: Text;
}
/**
 * 首次执行或某次重试。编号从 1 连续递增，后续尝试不覆盖之前的尝试。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "attempt".
 */
export interface ExecutionAttempt {
  number: number;
  status: AttemptStatus;
  startedAt: Timestamp;
  finishedAt: Timestamp;
  reason?: Reason;
  error?: {
    type?: ShortText;
    message: Text;
  };
  /**
   * @maxItems 500
   */
  steps: ExecutionStep[];
}
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "step".
 */
export interface ExecutionStep {
  id: Slug;
  /**
   * 局部标识：小写字母、数字和单个连字符，用于步骤、规则、配置、项目等。
   */
  caseStep?: string;
  title: ShortText;
  status: StepStatus;
  /**
   * @maxItems 500
   */
  assertions?: ExecutionAssertion[];
}
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "assertion".
 */
export interface ExecutionAssertion {
  id: Slug;
  description: ShortText;
  expected: Text;
  actual: Text;
  passed: boolean;
}
/**
 * 质量门禁策略。规范类资产，只定义规则，规则的求值由门禁能力实现。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "QualityGatePolicy".
 */
export interface QualityGatePolicy {
  schemaVersion: 1;
  kind: 'QualityGatePolicy';
  id: QualityGatePolicyId;
  version: Version;
  project?: Slug;
  title: ShortText;
  description?: Text;
  /**
   * @minItems 1
   * @maxItems 100
   */
  rules: [QualityGateRule, ...QualityGateRule[]];
  labels?: Labels;
  links?: Links;
  origin: Origin;
  review: Review;
}
export interface QualityGateRuleCasesPassed {
  id: Slug;
  type: 'cases-passed';
  level: 'blocking' | 'warning';
  description?: Text;
  params: CasesPassedParams;
}
/**
 * 选中的用例在每个配置下的最终状态都必须是 Passed。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "casesPassedParams".
 */
export interface CasesPassedParams {
  priorities?: Priorities;
  labels?: Labels;
}
export interface QualityGateRuleRequirementsCovered {
  id: Slug;
  type: 'requirements-covered';
  level: 'blocking' | 'warning';
  description?: Text;
  params: RequirementsCoveredParams;
}
/**
 * 选中的需求都必须有已批准的验收标准，且每条验收标准都被 Passed 的执行覆盖。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "requirementsCoveredParams".
 */
export interface RequirementsCoveredParams {
  priorities?: Priorities;
}
export interface QualityGateRuleStatusLimit {
  id: Slug;
  type: 'status-limit';
  level: 'blocking' | 'warning';
  description?: Text;
  params: StatusLimitParams;
}
/**
 * 某种非通过状态的执行数量上限。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "statusLimitParams".
 */
export interface StatusLimitParams {
  status: 'Failed' | 'Error' | 'Blocked' | 'Skipped' | 'Not Run' | 'Flaky';
  max: number;
}
export interface QualityGateRuleNoOpenDefects {
  id: Slug;
  type: 'no-open-defects';
  level: 'blocking' | 'warning';
  description?: Text;
  params: NoOpenDefectsParams;
}
/**
 * 不允许存在达到该严重程度且未关闭的缺陷。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "noOpenDefectsParams".
 */
export interface NoOpenDefectsParams {
  minSeverity: Severity;
}
export interface QualityGateRuleRequiredEvidence {
  id: Slug;
  type: 'required-evidence';
  level: 'blocking' | 'warning';
  description?: Text;
  params: RequiredEvidenceParams;
}
/**
 * 指定测试类型的执行必须具备的证据类型。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "requiredEvidenceParams".
 */
export interface RequiredEvidenceParams {
  /**
   * @minItems 1
   */
  testTypes: [TestType, ...TestType[]];
  /**
   * @minItems 1
   */
  evidenceTypes: [EvidenceType, ...EvidenceType[]];
  /**
   * @minItems 1
   */
  statuses?: [TestStatus, ...TestStatus[]];
}
/**
 * 需求。规范类资产，带内容版本与审核状态。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "Requirement".
 */
export interface Requirement {
  schemaVersion: 1;
  kind: 'Requirement';
  id: RequirementId;
  version: Version;
  project?: Slug;
  title: ShortText;
  description?: Text;
  priority: Priority;
  category?: 'functional' | 'non-functional' | 'constraint';
  parent?: Ref;
  labels?: Labels;
  links?: Links;
  origin: Origin;
  review: Review;
}
/**
 * 测试用例。规范类资产，引用它覆盖的验收标准。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "TestCase".
 */
export interface TestCase {
  schemaVersion: 1;
  kind: 'TestCase';
  id: TestCaseId;
  version: Version;
  project?: Slug;
  title: ShortText;
  description?: Text;
  testType: TestType;
  priority: Priority;
  /**
   * 覆盖的验收标准。探索性用例可以为空。
   *
   * @maxItems 200
   */
  covers: Ref[];
  /**
   * @maxItems 50
   */
  preconditions?: Text[];
  /**
   * @minItems 1
   * @maxItems 500
   */
  steps: [TestCaseStep, ...TestCaseStep[]];
  automation?: {
    status: 'none' | 'planned' | 'automated';
    /**
     * 自动化脚本相对项目根目录的位置，仅作记录，校验时不读取。
     */
    entry?: string;
  };
  labels?: Labels;
  links?: Links;
  origin: Origin;
  review: Review;
}
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "caseStep".
 */
export interface TestCaseStep {
  id: Slug;
  action: Text;
  expected?: Text;
}
/**
 * 测试运行清单：一次完整测试运行的环境、配置矩阵、计划范围与基线版本。属于执行记录资产，是事实记录，不带审核状态。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "TestRun".
 */
export interface TestRun {
  schemaVersion: 1;
  kind: 'TestRun';
  id: TestRunId;
  project?: Slug;
  title?: ShortText;
  /**
   * formal 可作为正式验收依据；exploratory 用于探索，可以使用草稿用例。
   */
  purpose: 'formal' | 'exploratory';
  /**
   * 局部标识：小写字母、数字和单个连字符，用于步骤、规则、配置、项目等。
   */
  stage?: string;
  state: 'running' | 'completed' | 'aborted';
  createdAt: Timestamp;
  startedAt: Timestamp;
  finishedAt?: Timestamp;
  recordedBy: Actor;
  trigger: {
    type: 'manual' | 'ci' | 'schedule' | 'agent';
    by: Actor;
  };
  /**
   * 被测对象的代码或部署版本。
   */
  build?: {
    version?: ShortText;
    revision?: ShortText;
    deployment?: ShortText;
  };
  environment: {
    id: Slug;
    name?: ShortText;
    baseUrl?: Uri;
  };
  /**
   * @minItems 1
   * @maxItems 100
   */
  configurations: [RunConfiguration, ...RunConfiguration[]];
  /**
   * @minItems 1
   * @maxItems 10000
   */
  plan: [RunPlanItem, ...RunPlanItem[]];
  /**
   * 运行时生效的规范类资产版本。正式运行必须固定门禁策略。
   */
  baseline?: {
    defectLedger?: {
      digest: Digest;
      snapshot: RunDefectLedger;
    };
    qualityGatePolicy?: PinnedRef;
    /**
     * @maxItems 10000
     */
    requirements?: PinnedRef[];
    /**
     * @maxItems 10000
     */
    acceptanceCriteria?: PinnedRef[];
  };
  /**
   * 执行信息：执行引擎与版本、被执行脚本文件的摘要、重试设置。可选字段，不改变格式版本。
   */
  execution?: {
    engine: {
      name: Slug;
      version: ShortText;
    };
    /**
     * @maxItems 10000
     */
    scripts?: {
      /**
       * 脚本相对 Playwright 配置所在目录的位置。
       */
      path: string;
      digest: Digest;
      size: number;
    }[];
    /**
     * 正式合成 Web 运行的计划字节摘要、审核摘要和执行范围摘要；这些标识不构成授权、身份或通过证明。
     */
    declarativeWeb?: {
      planDigest: Digest;
      reviewDigest: Digest;
      executionDigest: Digest;
      /**
       * 新多页面正式运行的逐轮旁车原始字节摘要和低敏镜像；旧记录可读，未锚定旁车不可归档。
       */
      scenarioBinding?: {
        digest: Digest;
        executionDigest: Digest;
        fixtureDigest: Digest;
        runnerDigest: Digest;
        evidencePolicyDigest: Digest;
        round: number;
        maxRequests: number;
        maxPostRequests: number;
      };
    };
    /**
     * 经过审核的声明式 API 计划原始字节摘要；运行结束后可绑定脱敏入库的唯一观测附件摘要。缺少观测不覆盖失败事实，但不得放行。
     */
    declarativeApi?: {
      planDigest: Digest;
      observationDigest?: Digest;
    };
    /**
     * 固定合成 API 正式执行的材料摘要。摘要不是身份认证或通用代码执行许可。
     */
    reviewedApi?: {
      bindingDigest: Digest;
      bundleDigest: Digest;
      sourceDigest: Digest;
    };
    retries?: number;
    timeoutMs?: number;
  };
  abortReason?: Reason;
  labels?: Labels;
  links?: Links;
}
/**
 * 配置矩阵中的一项：浏览器、操作系统、设备与视口的组合。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "configuration".
 */
export interface RunConfiguration {
  id: Slug;
  browser?: {
    name: Slug;
    version?: ShortText;
  };
  os?: {
    name: Slug;
    version?: ShortText;
  };
  device?: {
    name: ShortText;
    category: 'desktop' | 'mobile' | 'tablet';
    /**
     * true 表示模拟设备，不得描述为真机结果。
     */
    emulated: boolean;
  };
  viewport?: {
    width: number;
    height: number;
  };
}
/**
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "planItem".
 */
export interface RunPlanItem {
  testCase: PinnedRef;
  /**
   * @minItems 1
   * @maxItems 100
   */
  configurations: [Slug, ...Slug[]];
}
/**
 * 人工申报的、该项目在指定时刻的完整缺陷台账；本地声明不是外部身份认证。
 *
 * This interface was referenced by `GeneratedTypeIndex`'s JSON-Schema
 * via the `definition` "defectLedger".
 */
export interface RunDefectLedger {
  schemaVersion: 1;
  version: Version;
  project: Slug;
  source: Slug;
  asOf: Timestamp;
  complete: true;
  review: Review;
  /**
   * @maxItems 1000
   */
  defects: {
    id: DefectId;
    severity: Severity;
    status: 'open' | 'confirmed' | 'in-progress' | 'fixed' | 'verified' | 'closed' | 'rejected' | 'duplicate';
  }[];
}
