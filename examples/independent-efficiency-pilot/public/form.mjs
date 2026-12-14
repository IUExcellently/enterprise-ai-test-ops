// 工程样例读取合成名额，浏览器不写服务状态。
export async function readCapacity() {
  const response = await fetch('/api/capacity');
  if (!response.ok) return null;
  const data = await response.json();
  return Number.isSafeInteger(data.available) ? data.available : null;
}
export function allowedApplicant(value) {
  return value.trim().length >= 2;
}
