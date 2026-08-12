/**
 * 与后端 ResponseDTO（SmartApply / SmartAdmin 语义）对齐：
 * 成功 code = 0、ok = true；失败 code 为业务错误码、ok = false；提示文案优先取 msg。
 */

/** 业务错误：msg 为后端中文文案，code 为业务错误码（30007 未登录 / 30200 额度不足 / 30100 业务异常 等） */
export class ApiBusinessError extends Error {
  code: number | null;
  constructor(message: string, code?: number | null) {
    super(message);
    this.name = "ApiBusinessError";
    this.code = typeof code === "number" ? code : null;
  }
}

function pickMessage(o: Record<string, unknown>): string {
  const m = o.msg ?? o.message ?? o.errorMessage ?? o.error ?? o.detail;
  if (typeof m === "string" && m.trim()) return m.trim();
  if (Array.isArray(o.errors)) {
    const first = o.errors[0];
    if (first && typeof first === "object" && first !== null) {
      const d = (first as Record<string, unknown>).defaultMessage;
      if (typeof d === "string" && d) return d;
    }
  }
  return "";
}

function pickCode(o: Record<string, unknown>): number | null {
  const c = o.code;
  return typeof c === "number" && Number.isFinite(c) ? c : null;
}

/** 是否像统一包装体（含 code 或显式 ok） */
function looksLikeResponseDto(o: Record<string, unknown>): boolean {
  return typeof o.code === "number" || typeof o.ok === "boolean";
}

function isBusinessSuccess(o: Record<string, unknown>): boolean {
  if (typeof o.ok === "boolean") return o.ok === true;
  const c = o.code;
  if (typeof c === "number") return c === 0;
  return true;
}

/** 从 JSON 中取出业务 data；若无包装则原样返回 */
export function unwrapResponseDto<T>(json: unknown): T {
  if (json === null || json === undefined) return json as T;
  if (typeof json !== "object") return json as T;
  const o = json as Record<string, unknown>;
  if (!looksLikeResponseDto(o)) return json as T;
  if (!isBusinessSuccess(o)) {
    throw new ApiBusinessError(pickMessage(o) || "请求失败", pickCode(o));
  }
  return (o.data as T) ?? (null as T);
}

export async function handleFetchJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    if (!res.ok) throw new Error(text || `请求失败 (${res.status})`);
    throw new Error("响应不是合法 JSON");
  }
  if (!res.ok) {
    if (json && typeof json === "object") {
      const msg = pickMessage(json as Record<string, unknown>);
      if (msg) throw new ApiBusinessError(msg, pickCode(json as Record<string, unknown>));
    }
    throw new Error(
      typeof json === "string" && json ? json : `请求失败 (${res.status})`
    );
  }
  return unwrapResponseDto<T>(json);
}

/** 解析 ResponseDTO：HTTP 成功但 code≠0 时返回 ok:false，供轮询等场景使用 */
export type ReadResponseDtoResult<T> =
  | { ok: true; data: T }
  | { ok: false; msg: string; code?: number };

export async function readResponseDto<T>(
  res: Response
): Promise<ReadResponseDtoResult<T>> {
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    if (!res.ok) {
      return { ok: false, msg: text.trim() || `请求失败 (${res.status})` };
    }
    return { ok: false, msg: "响应不是合法 JSON" };
  }
  if (!res.ok) {
    if (json && typeof json === "object") {
      const msg = pickMessage(json as Record<string, unknown>);
      if (msg) return { ok: false, msg };
    }
    return {
      ok: false,
      msg:
        typeof json === "string" && json
          ? json
          : `请求失败 (${res.status})`,
    };
  }
  if (json === null || typeof json !== "object") {
    return { ok: true, data: json as T };
  }
  const o = json as Record<string, unknown>;
  if (!looksLikeResponseDto(o)) {
    return { ok: true, data: json as T };
  }
  if (!isBusinessSuccess(o)) {
    const c = o.code;
    return {
      ok: false,
      msg: pickMessage(o) || "请求失败",
      code: typeof c === "number" ? c : undefined,
    };
  }
  return { ok: true, data: (o.data as T) ?? (null as T) };
}
