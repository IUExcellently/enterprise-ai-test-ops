import { KIND_INFO, type AssetKind } from './kinds.js';

/** Crockford Base32 小写字母表（去掉 i、l、o、u，避免与数字混淆）。 */
const ULID_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const ULID_TIME_LENGTH = 10;
const ULID_RANDOM_LENGTH = 16;
const MAX_ULID_TIME = 2 ** 48 - 1;

const NAMED_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ULID_BODY = /^[0-9a-hjkmnp-tv-z]{26}$/;

/** 判断 ID 是否符合该种类的规则（与 Schema 中的模式一致，供生成方在写入前自检）。 */
export function isValidAssetId(kind: AssetKind, id: string): boolean {
  const info = KIND_INFO[kind];
  const prefix = `${info.idPrefix}-`;
  if (!id.startsWith(prefix) || id.length > 64) return false;
  const body = id.slice(prefix.length);
  return info.category === 'normative' ? NAMED_ID.test(body) : ULID_BODY.test(body);
}

export interface UlidSource {
  /** 当前毫秒时间戳。 */
  readonly now: () => number;
  /** 填充随机字节。 */
  readonly random: (bytes: Uint8Array) => void;
}

const defaultSource: UlidSource = {
  now: () => Date.now(),
  random: (bytes) => {
    globalThis.crypto.getRandomValues(bytes);
  },
};

/**
 * 创建 ULID 生成器。同一毫秒内连续生成时随机部分加一，保证同一生成器的输出严格递增；
 * 时钟回拨时沿用上一次的时间戳，避免排序倒退。
 */
export function createUlidGenerator(source: UlidSource = defaultSource): () => string {
  let lastTime = -1;
  let lastRandom: number[] = [];
  return () => {
    let time = source.now();
    if (!Number.isInteger(time) || time < 0 || time > MAX_ULID_TIME) throw new RangeError('ULID 时间戳超出范围');
    if (time <= lastTime) {
      time = lastTime;
      lastRandom = incrementBase32(lastRandom);
    } else {
      lastTime = time;
      lastRandom = randomDigits(source);
    }
    return encodeTime(time) + lastRandom.map((d) => ULID_ALPHABET.charAt(d)).join('');
  };
}

function encodeTime(time: number): string {
  let out = '';
  let t = time;
  for (let i = 0; i < ULID_TIME_LENGTH; i += 1) {
    out = ULID_ALPHABET.charAt(t % 32) + out;
    t = Math.floor(t / 32);
  }
  return out;
}

function randomDigits(source: UlidSource): number[] {
  const bytes = new Uint8Array(ULID_RANDOM_LENGTH);
  source.random(bytes);
  // 每个字节取低 5 位，得到 16 个 Base32 数字，共 80 位随机数
  return [...bytes].map((b) => b & 31);
}

function incrementBase32(digits: number[]): number[] {
  const next = [...digits];
  for (let i = next.length - 1; i >= 0; i -= 1) {
    const d = next[i] ?? 0;
    if (d < 31) {
      next[i] = d + 1;
      return next;
    }
    next[i] = 0;
  }
  // 同一毫秒内生成超过 2^80 个 ID 才会走到这里，按 ULID 规范视为错误
  throw new RangeError('同一毫秒内 ULID 随机部分溢出');
}

const sharedGenerator = createUlidGenerator();

/** 为事实记录或缺陷生成 ID，例如 run-01jf3k8z9q4w7m2n5p6r8t0v1x。规范类资产的 ID 由使用者命名。 */
export function createAssetId(kind: AssetKind, generate: () => string = sharedGenerator): string {
  const info = KIND_INFO[kind];
  if (info.category === 'normative') throw new TypeError(`${kind} 的 ID 由使用者命名，不自动生成`);
  return `${info.idPrefix}-${generate()}`;
}
