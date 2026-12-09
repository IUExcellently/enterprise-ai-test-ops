/**
 * 解析与扫描的资源上限（design D10）。
 * 这些值是安全防护的一部分：后续若开放配置，也不得低于防护目的（例如不能关闭上限）。
 */
export const LIMITS = {
  /** 单个文件的最大字节数。 */
  maxFileBytes: 1024 * 1024,
  /** 文档中对象与数组的最大嵌套层数。 */
  maxNestingDepth: 64,
  /** 单次扫描最多处理的资产文件数。 */
  maxFiles: 10_000,
  /** 单次扫描累计读取的最大字节数。 */
  maxTotalBytes: 64 * 1024 * 1024,
  /** 目录扫描的最大深度（目标目录本身为 0）。 */
  maxDirectoryDepth: 32,
} as const;
